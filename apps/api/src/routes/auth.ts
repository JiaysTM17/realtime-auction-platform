import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { config } from "../config.js";
import { pool, withTransaction } from "../db.js";
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from "../lib/crypto.js";
import { sendError } from "../lib/errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";

const LoginBody = z.object({
  loginId: z.string().min(1),
  password: z.string().min(1),
});

const AcceptInviteBody = z.object({
  token: z.string().min(10),
  password: z.string().min(10, "Mật khẩu tối thiểu 10 ký tự"),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/sessions", async (req, reply) => {
    const parsed = LoginBody.safeParse(req.body);
    if (!parsed.success) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Thông tin đăng nhập không hợp lệ.");
    }

    const { loginId, password } = parsed.data;
    const accRes = await pool.query<{
      id: string;
      login_id: string;
      display_name: string;
      password_hash: string | null;
      role: string;
      status: string;
    }>(
      `SELECT id, login_id, display_name, password_hash, role, status
       FROM account WHERE login_id = $1`,
      [loginId],
    );

    const acc = accRes.rows[0];
    if (!acc || acc.status !== "active" || !acc.password_hash) {
      return sendError(req, reply, 401, "AUTH_REQUIRED", "Tài khoản hoặc mật khẩu không đúng.");
    }

    const valid = await verifyPassword(password, acc.password_hash);
    if (!valid) {
      return sendError(req, reply, 401, "AUTH_REQUIRED", "Tài khoản hoặc mật khẩu không đúng.");
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const csrfSecret = generateOpaqueToken(24);

    await pool.query(
      `INSERT INTO user_session (account_id, token_hash, csrf_secret, expires_at)
       VALUES ($1, $2, $3, clock_timestamp() + ($4 || ' hours')::interval)`,
      [acc.id, tokenHash, csrfSecret, String(config.SESSION_TTL_HOURS)],
    );

    reply.setCookie(config.SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: config.NODE_ENV !== "development" && config.NODE_ENV !== "test",
      sameSite: "lax",
      path: "/",
      maxAge: config.SESSION_TTL_HOURS * 3600,
    });

    return reply.status(200).send({
      account: {
        id: acc.id,
        loginId: acc.login_id,
        displayName: acc.display_name,
        role: acc.role,
      },
      csrfToken: csrfSecret,
    });
  });

  app.get("/v1/sessions/current", { preHandler: [requireAuth] }, async (req, reply) => {
    const actor = req.actor!;
    return reply.status(200).send({
      account: {
        id: actor.id,
        loginId: actor.loginId,
        displayName: actor.displayName,
        role: actor.role,
      },
      csrfToken: actor.csrfSecret,
    });
  });

  app.delete(
    "/v1/sessions/current",
    { preHandler: [requireAuth, requireCsrf] },
    async (req, reply) => {
      await pool.query(
        `UPDATE user_session SET revoked_at = clock_timestamp() WHERE id = $1`,
        [req.actor!.sessionId],
      );
      reply.clearCookie(config.SESSION_COOKIE_NAME, { path: "/" });
      return reply.status(204).send();
    },
  );

  app.post("/v1/invites/accept", async (req, reply) => {
    const parsed = AcceptInviteBody.safeParse(req.body);
    if (!parsed.success) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Token hoặc mật khẩu không hợp lệ.");
    }

    const tokenHash = sha256Hex(parsed.data.token);
    const passwordHash = await hashPassword(parsed.data.password);

    const activated = await withTransaction(async (client) => {
      const invRes = await client.query<{ id: string; account_id: string }>(
        `SELECT id, account_id FROM invite_token
         WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp()
         FOR UPDATE`,
        [tokenHash],
      );
      const inv = invRes.rows[0];
      if (!inv) return null;

      await client.query(`UPDATE invite_token SET used_at = clock_timestamp() WHERE id = $1`, [inv.id]);
      await client.query(
        `UPDATE account SET password_hash = $1, status = 'active', updated_at = clock_timestamp()
         WHERE id = $2 AND status = 'invited'`,
        [passwordHash, inv.account_id],
      );
      return inv.account_id;
    });

    if (!activated) {
      return sendError(req, reply, 400, "INVALID_INPUT", "Liên kết mời không hợp lệ hoặc đã hết hạn.");
    }

    return reply.status(200).send({ activated: true });
  });
}

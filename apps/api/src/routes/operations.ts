import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool, withTransaction } from "../db.js";
import { generateOpaqueToken, sha256Hex } from "../lib/crypto.js";
import { sendError } from "../lib/errors.js";
import { requireAuth, requireCsrf, requireRole } from "../middleware/auth.js";

const CreateInviteBody = z.object({
  loginId: z.string().min(3).max(120),
  displayName: z.string().min(2).max(120),
  role: z.enum(["member", "moderator", "operations", "admin"]),
});

const LockAccountBody = z.object({
  reason: z.string().min(5),
});

const FlagBody = z.object({
  enabled: z.boolean(),
  reason: z.string().min(5),
});

const UuidSchema = z.string().uuid();

export async function operationRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/v1/operations/audit",
    { preHandler: [requireAuth, requireRole("operations", "admin")] },
    async (req, reply) => {
      const query = req.query as { entityId?: string; correlationId?: string };
      if (query.entityId !== undefined && !UuidSchema.safeParse(query.entityId).success) {
        return sendError(req, reply, 422, "INVALID_INPUT", "entityId không hợp lệ.");
      }
      const res = await pool.query(
        `SELECT id, actor_type, actor_id, action, entity_type, entity_id,
                version_before, version_after, reason, public_reason, correlation_id, created_at
         FROM audit
         WHERE ($1::uuid IS NULL OR entity_id = $1)
           AND ($2::text IS NULL OR correlation_id = $2)
         ORDER BY created_at DESC, id DESC
         LIMIT 100`,
        [query.entityId ?? null, query.correlationId ?? null],
      );
      return reply.status(200).send({ items: res.rows });
    },
  );

  app.post(
    "/v1/operations/accounts/:id/lock",
    { preHandler: [requireAuth, requireCsrf, requireRole("admin")] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy tài khoản.");
      }
      if (id === req.actor!.id) {
        return sendError(req, reply, 403, "FORBIDDEN", "Không thể tự khóa tài khoản quản trị đang đăng nhập.");
      }
      const parsed = LockAccountBody.safeParse(req.body);
      if (!parsed.success) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Vui lòng nhập lý do khóa tài khoản.");
      }

      const found = await withTransaction(async (client) => {
        const upd = await client.query(
          `UPDATE account SET status = 'locked', updated_at = clock_timestamp() WHERE id = $1 RETURNING id`,
          [id],
        );
        if (upd.rowCount === 0) return false;

        await client.query(
          `UPDATE user_session SET revoked_at = clock_timestamp()
           WHERE account_id = $1 AND revoked_at IS NULL`,
          [id],
        );

        await client.query(
          `INSERT INTO audit (actor_type, actor_id, action, entity_type, entity_id, reason, correlation_id)
           VALUES ('user', $1, 'account.lock', 'account', $2, $3, $4)`,
          [req.actor!.id, id, parsed.data.reason, String(req.id)],
        );
        return true;
      });

      if (!found) {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy tài khoản.");
      }
      return reply.status(200).send({ id, status: "locked" });
    },
  );

  app.post(
    "/v1/operations/flags/:key",
    { preHandler: [requireAuth, requireCsrf, requireRole("operations", "admin")] },
    async (req, reply) => {
      const { key } = req.params as { key: string };
      if (key !== "bidding_frozen") {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy cờ hệ thống.");
      }
      const parsed = FlagBody.safeParse(req.body);
      if (!parsed.success) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Dữ liệu cờ hệ thống không hợp lệ.");
      }

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE system_flag
           SET enabled = $1, updated_by = $2, reason = $3, updated_at = clock_timestamp()
           WHERE flag_key = $4`,
          [parsed.data.enabled, req.actor!.id, parsed.data.reason, key],
        );
        await client.query(
          `INSERT INTO audit (actor_type, actor_id, action, entity_type, entity_id, reason, correlation_id)
           VALUES ('user', $1, $2, 'system', $1, $3, $4)`,
          [req.actor!.id, `flag.${key}.${parsed.data.enabled}`, parsed.data.reason, String(req.id)],
        );
      });

      return reply.status(200).send({ flagKey: key, enabled: parsed.data.enabled });
    },
  );

  app.post(
    "/v1/operations/accounts",
    { preHandler: [requireAuth, requireCsrf, requireRole("admin")] },
    async (req, reply) => {
      const parsed = CreateInviteBody.safeParse(req.body);
      if (!parsed.success) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Thông tin tài khoản mời không hợp lệ.");
      }

      const rawToken = generateOpaqueToken(24);
      const tokenHash = sha256Hex(rawToken);
      const accountId = randomUUID();

      try {
        await withTransaction(async (client) => {
          await client.query(
            `INSERT INTO account (id, login_id, display_name, role, status)
             VALUES ($1, $2, $3, $4, 'invited')`,
            [accountId, parsed.data.loginId, parsed.data.displayName, parsed.data.role],
          );
          await client.query(
            `INSERT INTO invite_token (account_id, token_hash, expires_at, created_by)
             VALUES ($1, $2, clock_timestamp() + interval '72 hours', $3)`,
            [accountId, tokenHash, req.actor!.id],
          );
          await client.query(
            `INSERT INTO audit (actor_type, actor_id, action, entity_type, entity_id, correlation_id)
             VALUES ('user', $1, 'account.invite', 'account', $2, $3)`,
            [req.actor!.id, accountId, String(req.id)],
          );
        });
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === "23505") {
          return sendError(req, reply, 409, "VERSION_CONFLICT", "Tên đăng nhập đã tồn tại.");
        }
        throw err;
      }

      return reply.status(201).send({ accountId, inviteToken: rawToken });
    },
  );
}

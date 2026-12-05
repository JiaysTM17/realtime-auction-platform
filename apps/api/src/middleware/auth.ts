import { timingSafeEqual } from "node:crypto";
import type { AccountRole } from "@auction/contracts";
import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config.js";
import { pool } from "../db.js";
import { sha256Hex } from "../lib/crypto.js";
import { sendError } from "../lib/errors.js";

export interface AuthActor {
  id: string;
  loginId: string;
  displayName: string;
  role: AccountRole;
  sessionId: string;
  csrfSecret: string;
}

declare module "fastify" {
  interface FastifyRequest {
    actor?: AuthActor;
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const rawToken = req.cookies[config.SESSION_COOKIE_NAME];
  if (!rawToken) {
    sendError(req, reply, 401, "AUTH_REQUIRED", "Vui lòng đăng nhập để tiếp tục.");
    return;
  }

  const tokenHash = sha256Hex(rawToken);
  const res = await pool.query<{
    id: string;
    login_id: string;
    display_name: string;
    role: AccountRole;
    status: string;
    session_id: string;
    csrf_secret: string;
  }>(
    `SELECT a.id, a.login_id, a.display_name, a.role, a.status,
            s.id AS session_id, s.csrf_secret
     FROM user_session s
     JOIN account a ON a.id = s.account_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > clock_timestamp()`,
    [tokenHash],
  );

  const row = res.rows[0];
  if (!row || row.status !== "active") {
    sendError(req, reply, 401, "AUTH_REQUIRED", "Phiên đăng nhập không hợp lệ hoặc tài khoản đã bị khóa.");
    return;
  }

  req.actor = {
    id: row.id,
    loginId: row.login_id,
    displayName: row.display_name,
    role: row.role,
    sessionId: row.session_id,
    csrfSecret: row.csrf_secret,
  };
}

export async function requireCsrf(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!req.actor) {
    sendError(req, reply, 401, "AUTH_REQUIRED", "Yêu cầu xác thực.");
    return;
  }
  const csrfHeader = req.headers["x-csrf-token"];
  if (typeof csrfHeader !== "string") {
    sendError(req, reply, 403, "FORBIDDEN", "Thiếu hoặc sai mã CSRF token.");
    return;
  }
  const expectedBuf = Buffer.from(req.actor.csrfSecret, "utf8");
  const actualBuf = Buffer.from(csrfHeader, "utf8");
  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    sendError(req, reply, 403, "FORBIDDEN", "Thiếu hoặc sai mã CSRF token.");
  }
}

export function requireRole(...roles: AccountRole[]) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!req.actor || !roles.includes(req.actor.role)) {
      sendError(req, reply, 403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
    }
  };
}

import { ResolveOrderInputSchema, type OrderRecord, type VndAmount } from "@auction/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool, withTransaction } from "../db.js";
import { sendError } from "../lib/errors.js";
import { requireAuth, requireCsrf, requireRole } from "../middleware/auth.js";

const UuidSchema = z.string().uuid();

function mapOrder(r: {
  id: string;
  auction_id: string;
  winning_bid_id: string;
  buyer_id: string;
  seller_id: string;
  final_amount: string;
  status: "new" | "completed" | "cancelled";
  resolve_reason: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}): OrderRecord {
  return {
    id: r.id,
    auctionId: r.auction_id,
    winningBidId: r.winning_bid_id,
    buyerId: r.buyer_id,
    sellerId: r.seller_id,
    finalAmount: r.final_amount as VndAmount,
    status: r.status,
    resolveReason: r.resolve_reason,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function orderRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/me/orders", { preHandler: [requireAuth] }, async (req, reply) => {
    const query = req.query as { auctionId?: string };
    if (query.auctionId !== undefined && !UuidSchema.safeParse(query.auctionId).success) {
      return sendError(req, reply, 422, "INVALID_INPUT", "auctionId không hợp lệ.");
    }
    const actorId = req.actor!.id;

    const res = await pool.query(
      `SELECT id, auction_id, winning_bid_id, buyer_id, seller_id,
              final_amount::text, status, resolve_reason, version, created_at, updated_at
       FROM trade_order
       WHERE (buyer_id = $1 OR seller_id = $1)
         AND ($2::uuid IS NULL OR auction_id = $2)
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [actorId, query.auctionId ?? null],
    );

    return reply.status(200).send({ items: res.rows.map(mapOrder) });
  });

  app.get("/v1/orders/:id", { preHandler: [requireAuth] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy đơn hàng.");
    }
    const res = await pool.query(
      `SELECT id, auction_id, winning_bid_id, buyer_id, seller_id,
              final_amount::text, status, resolve_reason, version, created_at, updated_at
       FROM trade_order WHERE id = $1`,
      [id],
    );
    const row = res.rows[0];
    if (!row) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy đơn hàng.");
    }

    const actor = req.actor!;
    const isParty = row.buyer_id === actor.id || row.seller_id === actor.id;
    const isOps = actor.role === "operations" || actor.role === "admin";
    if (!isParty && !isOps) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy đơn hàng.");
    }

    return reply.status(200).send(mapOrder(row));
  });

  app.post(
    "/v1/orders/:id/resolve",
    { preHandler: [requireAuth, requireCsrf, requireRole("operations", "admin")] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy đơn hàng.");
      }
      const parsed = ResolveOrderInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Dữ liệu xử lý đơn không hợp lệ.");
      }

      const input = parsed.data;
      const outcome = await withTransaction(async (client) => {
        const res = await client.query<{ status: string; version: number }>(
          `SELECT status, version FROM trade_order WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const ord = res.rows[0];
        if (!ord) return { err: [404, "NOT_FOUND", "Không tìm thấy đơn hàng."] as const };
        if (ord.version !== input.expectedVersion) {
          return { err: [409, "VERSION_CONFLICT", "Đơn hàng đã được cập nhật bởi nhân viên khác."] as const };
        }
        if (ord.status !== "new") {
          return { err: [409, "VERSION_CONFLICT", "Đơn hàng đã ở trạng thái cuối."] as const };
        }

        const nextStatus = input.action === "complete" ? "completed" : "cancelled";
        const upd = await client.query<{ version: number }>(
          `UPDATE trade_order
           SET status = $1, resolve_reason = $2, version = version + 1, updated_at = clock_timestamp()
           WHERE id = $3
           RETURNING version`,
          [nextStatus, input.reason, id],
        );
        const newVersion = upd.rows[0]!.version;

        await client.query(
          `INSERT INTO audit (actor_type, actor_id, action, entity_type, entity_id, version_before, version_after, reason, correlation_id)
           VALUES ('user', $1, $2, 'trade_order', $3, $4, $5, $6, $7)`,
          [req.actor!.id, `order.${input.action}`, id, ord.version, newVersion, input.reason, String(req.id)],
        );

        return { status: nextStatus, version: newVersion };
      });

      if ("err" in outcome && outcome.err) {
        return sendError(req, reply, outcome.err[0], outcome.err[1], outcome.err[2]);
      }
      return reply.status(200).send({ id, status: outcome.status, version: outcome.version });
    },
  );
}

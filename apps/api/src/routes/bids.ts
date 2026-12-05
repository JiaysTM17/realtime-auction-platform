import {
  PlaceBidInputSchema,
  type AuctionState,
  type BidRecord,
  type ErrorCode,
  type SseAuctionUpdatedPayload,
  type VndAmount,
} from "@auction/contracts";
import { computeDisplayAndAvailability, validateBidPlacement } from "@auction/domain";
import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool, withTransaction } from "../db.js";
import { sha256Hex } from "../lib/crypto.js";
import { sendError } from "../lib/errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";

const UuidSchema = z.string().uuid();

export async function bidRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/v1/auctions/:id/bids",
    {
      preHandler: [requireAuth, requireCsrf],
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 second",
          keyGenerator: (req) => `${req.actor?.id ?? req.ip}:${(req.params as { id: string }).id}`,
        },
      },
    },
    async (req, reply) => {
      const { id: auctionId } = req.params as { id: string };
      if (!UuidSchema.safeParse(auctionId).success) {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên đấu giá.");
      }
      const actorId = req.actor!.id;

      const idempotencyKey = req.headers["idempotency-key"];
      if (typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Thiếu hoặc sai định dạng header Idempotency-Key.");
      }

      const parsed = PlaceBidInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Số tiền đặt phải là chuỗi số nguyên VND hợp lệ.");
      }

      // Kiểm tra cờ dừng nhận giá khẩn cấp
      const flagRes = await pool.query<{ enabled: boolean }>(
        `SELECT enabled FROM system_flag WHERE flag_key = 'bidding_frozen'`,
      );
      if (flagRes.rows[0]?.enabled) {
        return sendError(req, reply, 503, "BIDDING_FROZEN", "Hệ thống đang tạm khóa đặt giá để đối soát kỹ thuật.");
      }

      const requestPath = `/v1/auctions/${auctionId}/bids`;
      const requestHash = sha256Hex(`${requestPath}:${parsed.data.amount}`);

      const outcome = await withTransaction(async (client) => {
        // 1. Chiếm khóa idempotency
        const idemIns = await client.query(
          `INSERT INTO command_result (actor_id, idempotency_key, request_path, request_hash, status_code, response_body)
           VALUES ($1, $2, $3, $4, 0, '{}'::jsonb)
           ON CONFLICT (actor_id, idempotency_key) DO NOTHING
           RETURNING actor_id`,
          [actorId, idempotencyKey, requestPath, requestHash],
        );

        if (idemIns.rowCount === 0) {
          const prevRes = await client.query<{
            request_hash: string;
            status_code: number;
            response_body: unknown;
          }>(
            `SELECT request_hash, status_code, response_body
             FROM command_result
             WHERE actor_id = $1 AND idempotency_key = $2`,
            [actorId, idempotencyKey],
          );
          const prev = prevRes.rows[0]!;
          if (prev.request_hash !== requestHash) {
            return {
              status: 409,
              body: {
                error: {
                  code: "KEY_REUSED" as ErrorCode,
                  message: "Idempotency-Key đã được sử dụng cho yêu cầu khác.",
                  correlationId: String(req.id),
                },
              },
            };
          }
          return { status: prev.status_code, body: prev.response_body };
        }

        // 2. Khóa hàng phiên đấu giá (FOR UPDATE)
        const aRes = await client.query<{
          seller_id: string;
          state: AuctionState;
          start_price: string;
          increment: string;
          starts_at: Date;
          ends_at: Date;
          version: number;
          leading_bid_id: string | null;
          leading_bidder_id: string | null;
          current_price: string | null;
        }>(
          `SELECT a.seller_id, a.state, a.start_price::text, a.increment::text,
                  a.starts_at, a.ends_at, a.version, a.leading_bid_id,
                  b.bidder_id AS leading_bidder_id, b.amount::text AS current_price
           FROM auction a
           LEFT JOIN bid b ON b.id = a.leading_bid_id
           WHERE a.id = $1
           FOR UPDATE OF a`,
          [auctionId],
        );

        const a = aRes.rows[0];
        if (!a) {
          const errBody = {
            error: {
              code: "NOT_FOUND" as ErrorCode,
              message: "Không tìm thấy phiên đấu giá.",
              correlationId: String(req.id),
            },
          };
          await client.query(
            `UPDATE command_result SET status_code = 404, response_body = $1 WHERE actor_id = $2 AND idempotency_key = $3`,
            [JSON.stringify(errBody), actorId, idempotencyKey],
          );
          return { status: 404, body: errBody };
        }

        // 3. Đọc clock_timestamp() duy nhất một lần sau khi chiếm khóa
        const nowRes = await client.query<{ now: Date }>(`SELECT clock_timestamp() AS now`);
        const now = nowRes.rows[0]!.now;

        const startPrice = BigInt(a.start_price);
        const increment = BigInt(a.increment);
        const currentPrice = a.current_price ? BigInt(a.current_price) : null;

        const validation = validateBidPlacement({
          state: a.state,
          startsAt: a.starts_at,
          endsAt: a.ends_at,
          now,
          sellerId: a.seller_id,
          actorId,
          leadingBidderId: a.leading_bidder_id,
          startPrice,
          increment,
          currentPrice,
          bidAmountRaw: parsed.data.amount,
        });

        if (!validation.ok) {
          const errBody = {
            error: {
              code: validation.code,
              message: validation.message,
              ...(validation.minimum ? { minimum: validation.minimum } : {}),
              correlationId: String(req.id),
            },
          };
          await client.query(
            `UPDATE command_result SET status_code = $1, response_body = $2 WHERE actor_id = $3 AND idempotency_key = $4`,
            [validation.httpStatus, JSON.stringify(errBody), actorId, idempotencyKey],
          );
          return { status: validation.httpStatus, body: errBody };
        }

        // 4. Lấy hoặc tạo bí danh ẩn danh cho người đấu trong phiên này
        const aliasLabel = `Người đấu #${actorId.slice(0, 4).toUpperCase()}`;
        const aliasRes = await client.query<{ alias_label: string }>(
          `INSERT INTO auction_alias (auction_id, bidder_id, alias_label)
           VALUES ($1, $2, $3)
           ON CONFLICT (auction_id, bidder_id) DO UPDATE SET alias_label = auction_alias.alias_label
           RETURNING alias_label`,
          [auctionId, actorId, aliasLabel],
        );
        const bidderAlias = aliasRes.rows[0]!.alias_label;

        const bidId = randomUUID();
        const newVersion = a.version + 1;

        await client.query(
          `INSERT INTO bid (id, auction_id, bidder_id, amount, version, accepted_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [bidId, auctionId, actorId, parsed.data.amount, newVersion, now],
        );

        await client.query(
          `UPDATE auction SET leading_bid_id = $1, version = $2, updated_at = $3 WHERE id = $4`,
          [bidId, newVersion, now, auctionId],
        );

        const { displayState, bidAvailability, minimum } = computeDisplayAndAvailability({
          state: a.state,
          startsAt: a.starts_at,
          endsAt: a.ends_at,
          now,
          startPrice,
          increment,
          currentPrice: validation.amount,
        });

        const latestBid: BidRecord = {
          bidId,
          bidderAlias,
          amount: parsed.data.amount as VndAmount,
          version: newVersion,
          acceptedAt: now.toISOString(),
        };

        const outboxPayload: SseAuctionUpdatedPayload = {
          id: auctionId,
          version: newVersion,
          state: a.state,
          displayState,
          currentPrice: parsed.data.amount as VndAmount,
          leadingBidId: bidId,
          minimum,
          bidAvailability,
          publicCancelReason: null,
          latestBid,
        };

        await client.query(
          `INSERT INTO outbox (auction_id, version, event_type, payload)
           VALUES ($1, $2, 'auction.updated', $3)`,
          [auctionId, newVersion, JSON.stringify(outboxPayload)],
        );

        const okBody = {
          bidId,
          amount: parsed.data.amount,
          version: newVersion,
          acceptedAt: now.toISOString(),
        };

        await client.query(
          `UPDATE command_result SET status_code = 201, response_body = $1 WHERE actor_id = $2 AND idempotency_key = $3`,
          [JSON.stringify(okBody), actorId, idempotencyKey],
        );

        return { status: 201, body: okBody };
      });

      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.get("/v1/auctions/:id/bids", { preHandler: [requireAuth] }, async (req, reply) => {
    const { id: auctionId } = req.params as { id: string };
    if (!UuidSchema.safeParse(auctionId).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên đấu giá.");
    }
    const query = req.query as { cursor?: string; limit?: string };
    const limit = Math.min(Math.max(Number(query.limit ?? 20) || 20, 1), 100);
    let cursorVersion: number | null = null;
    if (query.cursor !== undefined) {
      const parsedCursor = Number(query.cursor);
      if (!Number.isInteger(parsedCursor) || parsedCursor < 1) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Cursor phân trang không hợp lệ.");
      }
      cursorVersion = parsedCursor;
    }

    const res = await pool.query<{
      id: string;
      alias_label: string;
      amount: string;
      version: number;
      accepted_at: Date;
    }>(
      `SELECT b.id, COALESCE(aa.alias_label, 'Người đấu') AS alias_label,
              b.amount::text, b.version, b.accepted_at
       FROM bid b
       LEFT JOIN auction_alias aa ON aa.auction_id = b.auction_id AND aa.bidder_id = b.bidder_id
       WHERE b.auction_id = $1
         AND ($2::integer IS NULL OR b.version < $2)
       ORDER BY b.version DESC
       LIMIT $3`,
      [auctionId, cursorVersion, limit + 1],
    );

    const hasMore = res.rows.length > limit;
    const slice = res.rows.slice(0, limit);
    const items: BidRecord[] = slice.map((r) => ({
      bidId: r.id,
      bidderAlias: r.alias_label,
      amount: r.amount as VndAmount,
      version: r.version,
      acceptedAt: r.accepted_at.toISOString(),
    }));
    const nextCursor = hasMore ? String(slice[slice.length - 1]!.version) : null;

    return reply.status(200).send({ items, nextCursor });
  });
}

import {
  ModerationInputSchema,
  VndAmountSchema,
  type AuctionSnapshot,
  type AuctionState,
  type VndAmount,
} from "@auction/contracts";
import { canModerateAuction, computeDisplayAndAvailability } from "@auction/domain";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool, withTransaction } from "../db.js";
import { sendError } from "../lib/errors.js";
import { requireAuth, requireCsrf, requireRole } from "../middleware/auth.js";

const DraftBodySchema = z.object({
  title: z.string().max(120).optional(),
  description: z.string().max(5000).optional(),
  startPrice: VndAmountSchema.optional(),
  increment: VndAmountSchema.optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  imageIds: z.array(z.string().uuid()).max(10).optional(),
});

const UuidSchema = z.string().uuid();

const VersionBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
});

export async function buildAuctionSnapshot(auctionId: string): Promise<AuctionSnapshot | null> {
  const res = await pool.query<{
    id: string;
    title: string | null;
    description: string | null;
    seller_name: string;
    version: number;
    state: AuctionState;
    start_price: string | null;
    increment: string | null;
    current_price: string | null;
    leading_bid_id: string | null;
    public_cancel_reason: string | null;
    starts_at: Date | null;
    ends_at: Date | null;
    server_time: Date;
    image_ids: string[];
  }>(
    `SELECT a.id, a.title, a.description, acc.display_name AS seller_name,
            a.version, a.state, a.start_price::text, a.increment::text,
            b.amount::text AS current_price, a.leading_bid_id,
            a.public_cancel_reason, a.starts_at, a.ends_at,
            clock_timestamp() AS server_time,
            COALESCE(
              (SELECT array_agg(i.id ORDER BY i.sort_order ASC, i.id ASC)
               FROM image i WHERE i.auction_id = a.id AND i.status = 'ready'),
              '{}'::uuid[]
            ) AS image_ids
     FROM auction a
     JOIN account acc ON acc.id = a.seller_id
     LEFT JOIN bid b ON b.id = a.leading_bid_id
     WHERE a.id = $1`,
    [auctionId],
  );

  const r = res.rows[0];
  if (!r || !r.start_price || !r.increment || !r.starts_at || !r.ends_at) {
    return null;
  }

  const startPrice = BigInt(r.start_price);
  const increment = BigInt(r.increment);
  const currentPrice = r.current_price ? BigInt(r.current_price) : null;

  const { displayState, bidAvailability, minimum } = computeDisplayAndAvailability({
    state: r.state,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    now: r.server_time,
    startPrice,
    increment,
    currentPrice,
  });

  return {
    id: r.id,
    title: r.title ?? "",
    description: r.description ?? "",
    sellerAlias: r.seller_name,
    version: r.version,
    state: r.state,
    displayState,
    startPrice: r.start_price as VndAmount,
    increment: r.increment as VndAmount,
    currentPrice: (r.current_price as VndAmount | null) ?? null,
    leadingBidId: r.leading_bid_id,
    minimum,
    bidAvailability,
    publicCancelReason: r.public_cancel_reason,
    imageIds: r.image_ids,
    startsAt: r.starts_at.toISOString(),
    endsAt: r.ends_at.toISOString(),
    serverTime: r.server_time.toISOString(),
  };
}

export async function auctionRoutes(app: FastifyInstance): Promise<void> {
  // Danh sách công khai trong Pilot — dùng LATERAL JOIN chống N+1 (cố định <= 2 queries)
  app.get("/v1/auctions", { preHandler: [requireAuth] }, async (req, reply) => {
    const query = req.query as { q?: string; state?: string; cursor?: string; limit?: string };
    const limit = Math.min(Math.max(Number(query.limit ?? 20) || 20, 1), 100);
    const searchQ = query.q?.trim() ? `%${query.q.trim()}%` : null;

    let cursorEndsAt: string | null = null;
    let cursorId: string | null = null;
    if (query.cursor) {
      const parts = Buffer.from(query.cursor, "base64url").toString("utf8").split("|");
      const ts = parts[0];
      const id = parts[1];
      if (
        parts.length !== 2 ||
        !ts ||
        !id ||
        Number.isNaN(Date.parse(ts)) ||
        !UuidSchema.safeParse(id).success
      ) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Cursor phân trang không hợp lệ.");
      }
      cursorEndsAt = ts;
      cursorId = id;
    }

    const res = await pool.query<{
      id: string;
      title: string;
      state: AuctionState;
      start_price: string;
      increment: string;
      current_price: string | null;
      starts_at: Date;
      ends_at: Date;
      server_time: Date;
      cover_image_id: string | null;
    }>(
      `SELECT a.id, a.title, a.state, a.start_price::text, a.increment::text,
              b.amount::text AS current_price, a.starts_at, a.ends_at,
              clock_timestamp() AS server_time,
              img.id AS cover_image_id
       FROM auction a
       LEFT JOIN bid b ON b.id = a.leading_bid_id
       LEFT JOIN LATERAL (
         SELECT i.id FROM image i
         WHERE i.auction_id = a.id AND i.status = 'ready'
         ORDER BY i.sort_order ASC, i.id ASC
         LIMIT 1
       ) img ON TRUE
       WHERE a.state IN ('approved', 'sold', 'expired', 'cancelled')
         AND ($1::text IS NULL OR a.title ILIKE $1)
         AND ($2::timestamptz IS NULL OR (a.ends_at, a.id) > ($2::timestamptz, $3::uuid))
       ORDER BY a.ends_at ASC, a.id ASC
       LIMIT $4`,
      [searchQ, cursorEndsAt, cursorId, limit + 1],
    );

    const hasMore = res.rows.length > limit;
    const slice = res.rows.slice(0, limit);
    const items = slice
      .map((r) => {
        const { displayState, bidAvailability, minimum } = computeDisplayAndAvailability({
          state: r.state,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
          now: r.server_time,
          startPrice: BigInt(r.start_price),
          increment: BigInt(r.increment),
          currentPrice: r.current_price ? BigInt(r.current_price) : null,
        });
        return {
          id: r.id,
          title: r.title,
          state: r.state,
          displayState,
          bidAvailability,
          startPrice: r.start_price,
          currentPrice: r.current_price,
          minimum,
          coverImageId: r.cover_image_id,
          startsAt: r.starts_at.toISOString(),
          endsAt: r.ends_at.toISOString(),
        };
      })
      .filter((item) => !query.state || item.displayState === query.state);

    const last = slice[slice.length - 1];
    const nextCursor =
      hasMore && last
        ? Buffer.from(`${last.ends_at.toISOString()}|${last.id}`, "utf8").toString("base64url")
        : null;

    return reply.status(200).send({ items, nextCursor });
  });

  app.get("/v1/auctions/:id", { preHandler: [requireAuth] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên đấu giá.");
    }
    const snap = await buildAuctionSnapshot(id);
    if (!snap) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên đấu giá.");
    }
    if (snap.state === "draft") {
      const ownerRes = await pool.query<{ seller_id: string }>(
        `SELECT seller_id FROM auction WHERE id = $1`,
        [id],
      );
      if (ownerRes.rows[0]?.seller_id !== req.actor!.id) {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên đấu giá.");
      }
    }
    return reply.status(200).send(snap);
  });

  app.post("/v1/auctions", { preHandler: [requireAuth, requireCsrf] }, async (req, reply) => {
    const parsed = DraftBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Dữ liệu bản nháp không hợp lệ.");
    }

    const d = parsed.data;
    if (d.startsAt && d.endsAt && Date.parse(d.endsAt) <= Date.parse(d.startsAt)) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Thời điểm kết thúc phải sau thời điểm bắt đầu.");
    }
    const created = await withTransaction(async (client) => {
      const ins = await client.query<{ id: string; version: number }>(
        `INSERT INTO auction (seller_id, title, description, start_price, increment, starts_at, ends_at, state)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
         RETURNING id, version`,
        [
          req.actor!.id,
          d.title ?? null,
          d.description ?? null,
          d.startPrice ?? null,
          d.increment ?? null,
          d.startsAt ?? null,
          d.endsAt ?? null,
        ],
      );
      const row = ins.rows[0]!;
      if (d.imageIds?.length) {
        await client.query(
          `UPDATE image SET auction_id = $1
           WHERE id = ANY($2::uuid[]) AND owner_id = $3 AND status = 'ready'`,
          [row.id, d.imageIds, req.actor!.id],
        );
      }
      return row;
    });

    return reply.status(201).send({ id: created.id, state: "draft", version: created.version });
  });

  app.post("/v1/auctions/:id/submit", { preHandler: [requireAuth, requireCsrf] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên.");
    }
    const parsed = VersionBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Thiếu expectedVersion.");
    }

    const result = await withTransaction(async (client) => {
      const aRes = await client.query<{
        seller_id: string;
        state: AuctionState;
        version: number;
        title: string | null;
        description: string | null;
        start_price: string | null;
        increment: string | null;
        starts_at: Date | null;
        ends_at: Date | null;
        img_count: string;
      }>(
        `SELECT a.*, (SELECT count(*) FROM image i WHERE i.auction_id = a.id AND i.status = 'ready') AS img_count
         FROM auction a WHERE a.id = $1 FOR UPDATE`,
        [id],
      );
      const a = aRes.rows[0];
      if (!a || a.seller_id !== req.actor!.id) return { err: [404, "NOT_FOUND", "Không tìm thấy phiên."] as const };
      if (a.version !== parsed.data.expectedVersion) return { err: [409, "VERSION_CONFLICT", "Phiên bản không khớp."] as const };
      if (a.state !== "draft") return { err: [409, "VERSION_CONFLICT", "Chỉ bản nháp mới được gửi duyệt."] as const };

      if (!a.title || a.title.trim().length < 5 || !a.description || a.description.trim().length < 20 || !a.start_price || !a.increment || !a.starts_at || !a.ends_at || Number(a.img_count) < 1) {
        return { err: [422, "INVALID_INPUT", "Phiên gửi duyệt phải đủ tiêu đề, mô tả, giá, lịch và ít nhất 1 ảnh hợp lệ."] as const };
      }
      if (a.ends_at.getTime() <= a.starts_at.getTime()) {
        return { err: [422, "INVALID_INPUT", "Thời điểm kết thúc phải sau thời điểm bắt đầu."] as const };
      }

      const upd = await client.query<{ version: number }>(
        `UPDATE auction SET state = 'review', version = version + 1, updated_at = clock_timestamp()
         WHERE id = $1 RETURNING version`,
        [id],
      );
      return { version: upd.rows[0]!.version };
    });

    if ("err" in result && result.err) {
      return sendError(req, reply, result.err[0], result.err[1], result.err[2]);
    }
    return reply.status(200).send({ id, state: "review", version: result.version });
  });

  app.post(
    "/v1/auctions/:id/moderation",
    { preHandler: [requireAuth, requireCsrf, requireRole("moderator", "admin")] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên.");
      }
      const parsed = ModerationInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Dữ liệu kiểm duyệt không hợp lệ.");
      }

      const input = parsed.data;
      const result = await withTransaction(async (client) => {
        const aRes = await client.query<{
          seller_id: string;
          state: AuctionState;
          version: number;
          starts_at: Date;
          ends_at: Date;
        }>(`SELECT seller_id, state, version, starts_at, ends_at FROM auction WHERE id = $1 FOR UPDATE`, [id]);

        const a = aRes.rows[0];
        if (!a) return { err: [404, "NOT_FOUND", "Không tìm thấy phiên."] as const };
        if (!canModerateAuction(req.actor!.id, a.seller_id)) {
          return { err: [403, "FORBIDDEN", "Kiểm duyệt viên không được tự duyệt hoặc hủy phiên của chính mình."] as const };
        }
        if (a.version !== input.expectedVersion) {
          return { err: [409, "VERSION_CONFLICT", "Phiên bản dữ liệu đã thay đổi."] as const };
        }

        const nowRes = await client.query<{ now: Date }>(`SELECT clock_timestamp() AS now`);
        const now = nowRes.rows[0]!.now;

        let nextState: AuctionState;
        if (input.action === "approve") {
          if (a.state !== "review") return { err: [409, "VERSION_CONFLICT", "Chỉ duyệt được phiên đang chờ."] as const };
          if (a.starts_at <= now) return { err: [422, "INVALID_INPUT", "Giờ mở phiên phải ở tương lai khi duyệt."] as const };
          nextState = "approved";
        } else if (input.action === "return") {
          if (a.state !== "review") return { err: [409, "VERSION_CONFLICT", "Chỉ trả về được phiên đang chờ."] as const };
          if (!input.reason?.trim()) return { err: [422, "INVALID_INPUT", "Bắt buộc nhập lý do trả về."] as const };
          nextState = "draft";
        } else {
          if (a.state !== "approved" || now >= a.ends_at) {
            return { err: [409, "AUCTION_CLOSED", "Chỉ hủy được phiên đã duyệt trước giờ đóng."] as const };
          }
          if (!input.reason?.trim() || !input.publicReason?.trim()) {
            return { err: [422, "INVALID_INPUT", "Bắt buộc nhập cả lý do nội bộ và lý do công khai khi hủy."] as const };
          }
          nextState = "cancelled";
        }

        const upd = await client.query<{ version: number }>(
          `UPDATE auction
           SET state = $1,
               version = version + 1,
               return_reason = CASE WHEN $1 = 'draft' THEN $2 WHEN $1 = 'approved' THEN NULL ELSE return_reason END,
               public_cancel_reason = CASE WHEN $1 = 'cancelled' THEN $3 ELSE public_cancel_reason END,
               updated_at = clock_timestamp()
           WHERE id = $4
           RETURNING version`,
          [nextState, input.reason ?? null, input.publicReason ?? null, id],
        );

        const newVersion = upd.rows[0]!.version;

        await client.query(
          `INSERT INTO audit (actor_type, actor_id, action, entity_type, entity_id, version_before, version_after, reason, public_reason, correlation_id)
           VALUES ('user', $1, $2, 'auction', $3, $4, $5, $6, $7, $8)`,
          [
            req.actor!.id,
            `auction.${input.action}`,
            id,
            a.version,
            newVersion,
            input.reason ?? null,
            input.publicReason ?? null,
            String(req.id),
          ],
        );

        if (nextState === "cancelled") {
          const payload = {
            id,
            version: newVersion,
            state: "cancelled",
            displayState: "cancelled",
            currentPrice: null,
            leadingBidId: null,
            minimum: null,
            bidAvailability: "CANCELLED",
            publicCancelReason: input.publicReason ?? null,
          };
          await client.query(
            `INSERT INTO outbox (auction_id, version, event_type, payload) VALUES ($1, $2, 'auction.updated', $3)`,
            [id, newVersion, JSON.stringify(payload)],
          );
        }

        return { state: nextState, version: newVersion };
      });

      if ("err" in result && result.err) {
        return sendError(req, reply, result.err[0], result.err[1], result.err[2]);
      }
      return reply.status(200).send({ id, state: result.state, version: result.version });
    },
  );

  app.patch("/v1/auctions/:id", { preHandler: [requireAuth, requireCsrf] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên.");
    }
    const PatchBody = DraftBodySchema.extend({ expectedVersion: z.number().int().min(1) });
    const parsed = PatchBody.safeParse(req.body);
    if (!parsed.success) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Dữ liệu cập nhật bản nháp không hợp lệ.");
    }
    const d = parsed.data;
    if (d.startsAt && d.endsAt && Date.parse(d.endsAt) <= Date.parse(d.startsAt)) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Thời điểm kết thúc phải sau thời điểm bắt đầu.");
    }
    const outcome = await withTransaction(async (client) => {
      const aRes = await client.query<{ seller_id: string; state: AuctionState; version: number }>(
        `SELECT seller_id, state, version FROM auction WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const a = aRes.rows[0];
      if (!a || a.seller_id !== req.actor!.id) return { err: [404, "NOT_FOUND", "Không tìm thấy phiên."] as const };
      if (a.state !== "draft") return { err: [409, "VERSION_CONFLICT", "Chỉ được sửa phiên ở trạng thái nháp."] as const };
      if (a.version !== d.expectedVersion) return { err: [409, "VERSION_CONFLICT", "Phiên bản không khớp."] as const };

      const upd = await client.query<{ version: number }>(
        `UPDATE auction
         SET title = COALESCE($1, title),
             description = COALESCE($2, description),
             start_price = COALESCE($3, start_price),
             increment = COALESCE($4, increment),
             starts_at = COALESCE($5, starts_at),
             ends_at = COALESCE($6, ends_at),
             version = version + 1,
             updated_at = clock_timestamp()
         WHERE id = $7
         RETURNING version`,
        [d.title ?? null, d.description ?? null, d.startPrice ?? null, d.increment ?? null, d.startsAt ?? null, d.endsAt ?? null, id],
      );
      if (d.imageIds) {
        await client.query(`UPDATE image SET auction_id = NULL WHERE auction_id = $1 AND owner_id = $2`, [id, req.actor!.id]);
        if (d.imageIds.length > 0) {
          await client.query(
            `UPDATE image SET auction_id = $1 WHERE id = ANY($2::uuid[]) AND owner_id = $3 AND status = 'ready'`,
            [id, d.imageIds, req.actor!.id],
          );
        }
      }
      return { version: upd.rows[0]!.version };
    });

    if ("err" in outcome && outcome.err) {
      return sendError(req, reply, outcome.err[0], outcome.err[1], outcome.err[2]);
    }
    return reply.status(200).send({ id, state: "draft", version: outcome.version });
  });

  app.post("/v1/auctions/:id/withdraw", { preHandler: [requireAuth, requireCsrf] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên.");
    }
    const parsed = VersionBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(req, reply, 422, "INVALID_INPUT", "Thiếu expectedVersion.");
    }
    const outcome = await withTransaction(async (client) => {
      const aRes = await client.query<{ seller_id: string; state: AuctionState; version: number }>(
        `SELECT seller_id, state, version FROM auction WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const a = aRes.rows[0];
      if (!a || a.seller_id !== req.actor!.id) return { err: [404, "NOT_FOUND", "Không tìm thấy phiên."] as const };
      if (a.state !== "review") return { err: [409, "VERSION_CONFLICT", "Chỉ rút được phiên đang chờ duyệt."] as const };
      if (a.version !== parsed.data.expectedVersion) return { err: [409, "VERSION_CONFLICT", "Phiên bản không khớp."] as const };

      const upd = await client.query<{ version: number }>(
        `UPDATE auction SET state = 'draft', version = version + 1, updated_at = clock_timestamp()
         WHERE id = $1 RETURNING version`,
        [id],
      );
      return { version: upd.rows[0]!.version };
    });

    if ("err" in outcome && outcome.err) {
      return sendError(req, reply, outcome.err[0], outcome.err[1], outcome.err[2]);
    }
    return reply.status(200).send({ id, state: "draft", version: outcome.version });
  });

  app.get("/v1/me/auctions", { preHandler: [requireAuth] }, async (req, reply) => {
    const res = await pool.query(
      `SELECT id, title, description, state, start_price::text AS "startPrice", increment::text,
              starts_at AS "startsAt", ends_at AS "endsAt", version, return_reason AS "returnReason",
              created_at AS "createdAt"
       FROM auction
       WHERE seller_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [req.actor!.id],
    );
    return reply.status(200).send({ items: res.rows });
  });

  app.get(
    "/v1/moderation/queue",
    { preHandler: [requireAuth, requireRole("moderator", "admin")] },
    async (_req, reply) => {
      const res = await pool.query(
        `SELECT a.id, a.seller_id AS "sellerId", acc.display_name AS "sellerName",
                a.title, a.description, a.start_price::text AS "startPrice", a.increment::text,
                a.starts_at AS "startsAt", a.ends_at AS "endsAt", a.version, a.created_at AS "createdAt"
         FROM auction a
         JOIN account acc ON acc.id = a.seller_id
         WHERE a.state = 'review'
         ORDER BY a.created_at ASC, a.id ASC
         LIMIT 50`,
      );
      return reply.status(200).send({ items: res.rows });
    },
  );
}

import type { SseAuctionUpdatedPayload } from "@auction/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { config } from "../config.js";

const UuidSchema = z.string().uuid();
import { pool } from "../db.js";
import { sendError } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { sseHub } from "../services/sse-hub.js";
import { buildAuctionSnapshot } from "./auctions.js";

function writeSseFrame(raw: NodeJS.WritableStream, event: string, data: unknown, id?: number): void {
  if (id !== undefined) raw.write(`id: ${id}\n`);
  raw.write(`event: ${event}\n`);
  raw.write(`data: ${JSON.stringify(data)}\n\n`);
}

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/auctions/:id/events", { preHandler: [requireAuth] }, async (req, reply) => {
    const { id: auctionId } = req.params as { id: string };
    if (!UuidSchema.safeParse(auctionId).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên đấu giá.");
    }
    const sessionId = req.actor!.sessionId;

    // 1. Đăng ký kênh Pub/Sub trước và đệm thông báo trong lúc đọc snapshot từ DB
    let snapshotSent = false;
    let lastSentVersion = 0;
    const buffer: SseAuctionUpdatedPayload[] = [];

    const unsubscribe = await sseHub.subscribe(auctionId, (payload) => {
      if (!snapshotSent) {
        buffer.push(payload);
        return;
      }
      if (payload.version > lastSentVersion) {
        lastSentVersion = payload.version;
        writeSseFrame(reply.raw, "auction.updated", payload, payload.version);
      }
    });

    let snapshot;
    try {
      snapshot = await buildAuctionSnapshot(auctionId);
    } catch (err) {
      await unsubscribe();
      throw err;
    }
    if (!snapshot || snapshot.state === "draft") {
      await unsubscribe();
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy phiên đấu giá.");
    }

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    // 2. Gửi snapshot đầu luồng và xả bộ đệm
    lastSentVersion = snapshot.version;
    writeSseFrame(reply.raw, "snapshot", snapshot, snapshot.version);
    snapshotSent = true;

    for (const buffered of buffer) {
      if (buffered.version > lastSentVersion) {
        lastSentVersion = buffered.version;
        writeSseFrame(reply.raw, "auction.updated", buffered, buffered.version);
      }
    }
    buffer.length = 0;

    // 3. Heartbeat mỗi 10s kèm dbVersion & kiểm tra thu hồi quyền tài khoản
    const timer = setInterval(async () => {
      try {
        const check = await pool.query<{
          status: string;
          revoked_at: Date | null;
          db_version: number;
          server_time: Date;
        }>(
          `SELECT acc.status, s.revoked_at, a.version AS db_version, clock_timestamp() AS server_time
           FROM user_session s
           JOIN account acc ON acc.id = s.account_id
           JOIN auction a ON a.id = $2
           WHERE s.id = $1`,
          [sessionId, auctionId],
        );
        const row = check.rows[0];
        if (!row || row.status !== "active" || row.revoked_at !== null) {
          writeSseFrame(reply.raw, "stream.revoked", { reason: "ACCOUNT_LOCKED" });
          cleanup();
          reply.raw.end();
          return;
        }
        writeSseFrame(reply.raw, "heartbeat", {
          serverTime: row.server_time.toISOString(),
          dbVersion: row.db_version,
        });
      } catch {
        // Ignore transient heartbeat DB error
      }
    }, config.SSE_HEARTBEAT_MS);

    const cleanup = () => {
      clearInterval(timer);
      void unsubscribe();
    };

    req.raw.on("close", cleanup);
    return reply;
  });
}

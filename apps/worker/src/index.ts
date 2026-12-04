import { Redis } from "ioredis";
import { Pool } from "pg";
import pino from "pino";
import { runOrphanImageCleanup } from "./image-cleanup.js";
import { runOutboxRelayBatch } from "./outbox-relay.js";
import { runSettlementBatch } from "./settlement.js";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });
const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://auction:auction_dev_pass@localhost:5432/auction_db";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const SETTLEMENT_POLL_MS = Number(process.env.SETTLEMENT_POLL_MS ?? 1000);
const OUTBOX_POLL_MS = Number(process.env.OUTBOX_POLL_MS ?? 200);
const WORKER_ID = process.env.WORKER_ID ?? `worker-${process.pid}`;

const pool = new Pool({ connectionString: DATABASE_URL, max: 10 });
const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });

async function main() {
  logger.info({ workerId: WORKER_ID }, "Auction worker started");

  setInterval(() => {
    void runSettlementBatch(pool, WORKER_ID).catch((err) => logger.error({ err }, "Settlement error"));
  }, SETTLEMENT_POLL_MS);

  setInterval(() => {
    void runOutboxRelayBatch(pool, redis).catch((err) => logger.error({ err }, "Outbox relay error"));
  }, OUTBOX_POLL_MS);

  setInterval(() => {
    void runOrphanImageCleanup(pool, 24).catch((err) => logger.error({ err }, "Image cleanup error"));
  }, 3_600_000); // Chạy mỗi 1 giờ
}

main().catch((err) => {
  logger.error({ err }, "Worker fatal error");
  process.exit(1);
});

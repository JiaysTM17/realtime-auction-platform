import { Redis } from "ioredis";
import { Pool } from "pg";
import pino from "pino";
import { runOrphanImageCleanup } from "./image-cleanup.js";
import { runOutboxRelayBatch } from "./outbox-relay.js";
import { createGuardedRunner } from "./scheduler.js";
import { runSettlementBatch } from "./settlement.js";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });
const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://auction:auction_dev_pass@localhost:5432/auction_db";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const SETTLEMENT_POLL_MS = Number(process.env.SETTLEMENT_POLL_MS ?? 1000);
const OUTBOX_POLL_MS = Number(process.env.OUTBOX_POLL_MS ?? 200);
const WORKER_ID = process.env.WORKER_ID ?? `worker-${process.pid}`;

const pool = new Pool({ connectionString: DATABASE_URL, max: 10 });
const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
redis.on("error", (err) => logger.warn({ err }, "Worker Redis connection error"));

async function main() {
  logger.info({ workerId: WORKER_ID }, "Auction worker started");

  const runSettlement = createGuardedRunner(
    async () => {
      await runSettlementBatch(pool, WORKER_ID);
    },
    (err) => logger.error({ err }, "Settlement error"),
  );
  const runOutbox = createGuardedRunner(
    async () => {
      await runOutboxRelayBatch(pool, redis);
    },
    (err) => logger.error({ err }, "Outbox relay error"),
  );
  const runCleanup = createGuardedRunner(
    async () => {
      await runOrphanImageCleanup(pool, 24);
    },
    (err) => logger.error({ err }, "Image cleanup error"),
  );

  const timers = [
    setInterval(() => void runSettlement(), SETTLEMENT_POLL_MS),
    setInterval(() => void runOutbox(), OUTBOX_POLL_MS),
    setInterval(() => void runCleanup(), 3_600_000),
  ];

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down auction worker");
    for (const t of timers) clearInterval(t);
    await Promise.allSettled([redis.quit(), pool.end()]);
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "Worker fatal error");
  process.exit(1);
});

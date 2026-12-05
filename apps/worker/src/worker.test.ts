import type { Redis } from "ioredis";
import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import { runOrphanImageCleanup } from "./image-cleanup.js";
import { runOutboxRelayBatch } from "./outbox-relay.js";
import { createGuardedRunner } from "./scheduler.js";
import { runSettlementBatch } from "./settlement.js";

describe("@auction/worker — Settlement, Outbox Relay & Cleanup", () => {
  it("settles due auction with leading bid into sold + trade_order + outbox", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: "auc-1",
            seller_id: "seller-1",
            leading_bid_id: "bid-1",
            version: 3,
          },
        ],
      }) // SELECT ... FOR UPDATE SKIP LOCKED
      .mockResolvedValueOnce({ rows: [{ bidder_id: "buyer-1", amount: "250000" }] }) // SELECT bid
      .mockResolvedValueOnce({ rows: [] }) // INSERT trade_order
      .mockResolvedValueOnce({ rows: [] }) // UPDATE auction -> sold
      .mockResolvedValueOnce({ rows: [] }) // INSERT outbox
      .mockResolvedValueOnce({ rows: [] }) // INSERT audit
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const release = vi.fn();
    const pool = {
      connect: vi.fn().mockResolvedValue({ query, release }),
    } as unknown as Pool;

    const count = await runSettlementBatch(pool, "worker-test");
    expect(count).toBe(1);
    expect(query).toHaveBeenCalledWith("COMMIT");
    expect(release).toHaveBeenCalledTimes(1);

    const outboxCall = query.mock.calls.find(
      (c) => typeof c[0] === "string" && c[0].includes("INSERT INTO outbox"),
    );
    expect(outboxCall).toBeDefined();
    const payload = JSON.parse(outboxCall![1][2] as string);
    expect(payload.state).toBe("sold");
    expect(payload.version).toBe(4);
    expect(payload.currentPrice).toBe("250000");
  });

  it("settles due auction without leading bid into expired + outbox", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: "auc-2",
            seller_id: "seller-1",
            leading_bid_id: null,
            version: 1,
          },
        ],
      }) // SELECT ... FOR UPDATE SKIP LOCKED
      .mockResolvedValueOnce({ rows: [] }) // UPDATE auction -> expired
      .mockResolvedValueOnce({ rows: [] }) // INSERT outbox
      .mockResolvedValueOnce({ rows: [] }) // INSERT audit
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const release = vi.fn();
    const pool = {
      connect: vi.fn().mockResolvedValue({ query, release }),
    } as unknown as Pool;

    const count = await runSettlementBatch(pool, "worker-test");
    expect(count).toBe(1);
    expect(query).toHaveBeenCalledWith("COMMIT");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("rolls back settlement transaction on error", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockRejectedValueOnce(new Error("DB lock error")) // SELECT
      .mockResolvedValueOnce({ rows: [] }); // ROLLBACK

    const release = vi.fn();
    const pool = {
      connect: vi.fn().mockResolvedValue({ query, release }),
    } as unknown as Pool;

    await expect(runSettlementBatch(pool)).rejects.toThrow("DB lock error");
    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("outbox relay skips UPDATE when batch is empty", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // SELECT outbox
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const release = vi.fn();
    const pool = { connect: vi.fn().mockResolvedValue({ query, release }) } as unknown as Pool;
    const redis = { publish: vi.fn() } as unknown as Redis;

    const count = await runOutboxRelayBatch(pool, redis);
    expect(count).toBe(0);
    expect(redis.publish).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("outbox relay publishes to Redis and marks batch published in one UPDATE", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          { id: "10", auction_id: "auc-1", payload: { id: "auc-1", version: 2 } },
          { id: "11", auction_id: "auc-2", payload: { id: "auc-2", version: 3 } },
        ],
      }) // SELECT outbox
      .mockResolvedValueOnce({ rows: [] }) // batched UPDATE
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const release = vi.fn();
    const pool = { connect: vi.fn().mockResolvedValue({ query, release }) } as unknown as Pool;
    const redis = { publish: vi.fn().mockResolvedValue(1) } as unknown as Redis;

    const count = await runOutboxRelayBatch(pool, redis);
    expect(count).toBe(2);
    expect(redis.publish).toHaveBeenCalledTimes(2);
    expect(redis.publish).toHaveBeenNthCalledWith(
      1,
      "auction:auc-1:events",
      JSON.stringify({ id: "auc-1", version: 2 }),
    );
    expect(query).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("WHERE id = ANY($1::bigint[])"),
      [["10", "11"]],
    );
  });

  it("runOrphanImageCleanup marks expired unattached images deleted", async () => {
    const pool = {
      query: vi.fn().mockResolvedValueOnce({ rowCount: 4 }),
    } as unknown as Pool;

    const cleaned = await runOrphanImageCleanup(pool, 24);
    expect(cleaned).toBe(4);
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'deleted'"), ["24"]);
  });

  it("createGuardedRunner skips overlapping ticks and recovers after error", async () => {
    let releaseTask!: () => void;
    const task = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseTask = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error("transient"))
      .mockResolvedValueOnce();
    const onError = vi.fn();

    const run = createGuardedRunner(task, onError);

    const first = run();
    const overlapping = await run();
    expect(overlapping).toBe(false);
    expect(task).toHaveBeenCalledTimes(1);

    releaseTask();
    expect(await first).toBe(true);

    expect(await run()).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);

    expect(await run()).toBe(true);
    expect(task).toHaveBeenCalledTimes(3);
  });
});

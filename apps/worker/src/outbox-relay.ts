import type { Redis } from "ioredis";
import type { Pool } from "pg";

export async function runOutboxRelayBatch(pool: Pool, redis: Redis): Promise<number> {
  const client = await pool.connect();
  let published = 0;
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const res = await client.query<{
      id: string;
      auction_id: string;
      payload: unknown;
    }>(
      `SELECT id, auction_id, payload
       FROM outbox
       WHERE published_at IS NULL
       ORDER BY id ASC
       LIMIT 100
       FOR UPDATE SKIP LOCKED`,
    );

    if (res.rows.length === 0) {
      await client.query("COMMIT");
      return 0;
    }

    const publishedIds: string[] = [];
    for (const row of res.rows) {
      await redis.publish(`auction:${row.auction_id}:events`, JSON.stringify(row.payload));
      publishedIds.push(row.id);
      published++;
    }

    await client.query(
      `UPDATE outbox SET published_at = clock_timestamp() WHERE id = ANY($1::bigint[])`,
      [publishedIds],
    );

    await client.query("COMMIT");
    return published;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

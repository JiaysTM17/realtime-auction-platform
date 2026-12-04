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

    for (const row of res.rows) {
      await redis.publish(`auction:${row.auction_id}:events`, JSON.stringify(row.payload));
      await client.query(`UPDATE outbox SET published_at = clock_timestamp() WHERE id = $1`, [row.id]);
      published++;
    }

    await client.query("COMMIT");
    return published;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

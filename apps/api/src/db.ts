import { Pool, type PoolClient } from "pg";
import { config } from "./config.js";

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: config.DB_POOL_MAX,
});

/**
 * Thực thi trong 1 PostgreSQL transaction với mức cô lập READ COMMITTED.
 * Bắt buộc dùng READ COMMITTED cho khóa hàng FOR UPDATE để giao dịch chờ khóa
 * đọc lại được trạng thái auction mới nhất thay vì lỗi 40001 serialization failure.
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

import type { Pool } from "pg";

/**
 * Dọn các ảnh nháp chưa gắn phiên quá TTL (mặc định 24 giờ cho Pilot D05).
 */
export async function runOrphanImageCleanup(pool: Pool, ttlHours = 24): Promise<number> {
  const res = await pool.query(
    `UPDATE image
     SET status = 'deleted'
     WHERE auction_id IS NULL
       AND status != 'deleted'
       AND created_at < clock_timestamp() - ($1 || ' hours')::interval`,
    [String(ttlHours)],
  );
  return res.rowCount ?? 0;
}

import type { SseAuctionUpdatedPayload, VndAmount } from "@auction/contracts";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

/**
 * Quét các phiên approved đã đến hạn (ends_at <= clock_timestamp()) bằng FOR UPDATE SKIP LOCKED
 * để nhiều worker chạy song song không bao giờ chốt trùng hoặc bỏ sót phiên (A06).
 */
export async function runSettlementBatch(pool: Pool, workerId = "worker-1"): Promise<number> {
  const client = await pool.connect();
  let settledCount = 0;
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");

    const dueRes = await client.query<{
      id: string;
      seller_id: string;
      leading_bid_id: string | null;
      version: number;
    }>(
      `SELECT id, seller_id, leading_bid_id, version
       FROM auction
       WHERE state = 'approved' AND ends_at <= clock_timestamp()
       ORDER BY ends_at ASC
       LIMIT 20
       FOR UPDATE SKIP LOCKED`,
    );

    for (const a of dueRes.rows) {
      const newVersion = a.version + 1;
      if (a.leading_bid_id) {
        const bidRes = await client.query<{ bidder_id: string; amount: string }>(
          `SELECT bidder_id, amount::text FROM bid WHERE id = $1 AND auction_id = $2`,
          [a.leading_bid_id, a.id],
        );
        const winBid = bidRes.rows[0]!;
        const orderId = randomUUID();

        await client.query(
          `INSERT INTO trade_order (id, auction_id, winning_bid_id, buyer_id, seller_id, final_amount, status, version)
           VALUES ($1, $2, $3, $4, $5, $6, 'new', 1)
           ON CONFLICT (auction_id) DO NOTHING`,
          [orderId, a.id, a.leading_bid_id, winBid.bidder_id, a.seller_id, winBid.amount],
        );

        await client.query(
          `UPDATE auction SET state = 'sold', version = $1, updated_at = clock_timestamp() WHERE id = $2`,
          [newVersion, a.id],
        );

        const payload: SseAuctionUpdatedPayload = {
          id: a.id,
          version: newVersion,
          state: "sold",
          displayState: "sold",
          currentPrice: winBid.amount as VndAmount,
          leadingBidId: a.leading_bid_id,
          minimum: null,
          bidAvailability: "AUCTION_CLOSED",
          publicCancelReason: null,
        };

        await client.query(
          `INSERT INTO outbox (auction_id, version, event_type, payload)
           VALUES ($1, $2, 'auction.updated', $3)
           ON CONFLICT (auction_id, version) DO NOTHING`,
          [a.id, newVersion, JSON.stringify(payload)],
        );

        await client.query(
          `INSERT INTO audit (actor_type, actor_id, action, entity_type, entity_id, version_before, version_after, correlation_id)
           VALUES ('system', $1, 'auction.settle.sold', 'auction', $2, $3, $4, $5)`,
          [workerId, a.id, a.version, newVersion, `settle-${a.id}`],
        );
      } else {
        await client.query(
          `UPDATE auction SET state = 'expired', version = $1, updated_at = clock_timestamp() WHERE id = $2`,
          [newVersion, a.id],
        );

        const payload: SseAuctionUpdatedPayload = {
          id: a.id,
          version: newVersion,
          state: "expired",
          displayState: "expired",
          currentPrice: null,
          leadingBidId: null,
          minimum: null,
          bidAvailability: "AUCTION_CLOSED",
          publicCancelReason: null,
        };

        await client.query(
          `INSERT INTO outbox (auction_id, version, event_type, payload)
           VALUES ($1, $2, 'auction.updated', $3)
           ON CONFLICT (auction_id, version) DO NOTHING`,
          [a.id, newVersion, JSON.stringify(payload)],
        );

        await client.query(
          `INSERT INTO audit (actor_type, actor_id, action, entity_type, entity_id, version_before, version_after, correlation_id)
           VALUES ('system', $1, 'auction.settle.expired', 'auction', $2, $3, $4, $5)`,
          [workerId, a.id, a.version, newVersion, `settle-${a.id}`],
        );
      }
      settledCount++;
    }

    await client.query("COMMIT");
    return settledCount;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

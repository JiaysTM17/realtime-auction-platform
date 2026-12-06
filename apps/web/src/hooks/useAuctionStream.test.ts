import type { BidRecord, SseAuctionUpdatedPayload } from "@auction/contracts";
import { describe, expect, it } from "vitest";
import { appendBidPage, applyAuctionUpdate, mergeLatestBid, safeParseSseJson } from "./useAuctionStream";

describe("@auction/web — useAuctionStream helpers", () => {
  it("safeParseSseJson returns null on malformed JSON instead of throwing", () => {
    expect(safeParseSseJson<{ dbVersion: number }>('{"dbVersion":4}')).toEqual({ dbVersion: 4 });
    expect(safeParseSseJson("not-json{")).toBeNull();
  });

  it("applyAuctionUpdate enforces monotonic versions and detects gaps", () => {
    const base: SseAuctionUpdatedPayload = {
      id: "auc-1",
      version: 5,
      state: "approved",
      displayState: "live",
      currentPrice: "200000",
      leadingBidId: "bid-5",
      minimum: "210000",
      bidAvailability: "OPEN",
      publicCancelReason: null,
    };

    expect(applyAuctionUpdate(5, base)).toBe("stale");
    expect(applyAuctionUpdate(6, base)).toBe("stale");
    expect(applyAuctionUpdate(4, base)).toBe("apply");
    expect(applyAuctionUpdate(3, base)).toBe("gap");
  });

  it("mergeLatestBid and appendBidPage deduplicate bidIds cleanly", () => {
    const b1: BidRecord = { bidId: "b1", bidderAlias: "Người đấu #1", amount: "100000", acceptedAt: "2026-12-06T10:00:00Z", version: 1 };
    const b2: BidRecord = { bidId: "b2", bidderAlias: "Người đấu #2", amount: "110000", acceptedAt: "2026-12-06T10:01:00Z", version: 2 };
    const b3: BidRecord = { bidId: "b3", bidderAlias: "Người đấu #3", amount: "120000", acceptedAt: "2026-12-06T10:02:00Z", version: 3 };

    expect(mergeLatestBid([b2, b1], b2).map((b) => b.bidId)).toEqual(["b2", "b1"]);
    expect(mergeLatestBid([b2, b1], b3).map((b) => b.bidId)).toEqual(["b3", "b2", "b1"]);
    expect(appendBidPage([b3, b2], [b2, b1]).map((b) => b.bidId)).toEqual(["b3", "b2", "b1"]);
  });
});

import { describe, expect, it } from "vitest";
import {
  canModerateAuction,
  computeDisplayAndAvailability,
  PILOT_MAX_VND,
  validateBidPlacement,
} from "./index.js";

describe("@auction/domain — Core Auction Rules", () => {
  const startsAt = new Date("2026-12-04T02:00:00Z"); // 09:00:00 VN
  const endsAt = new Date("2026-12-04T02:10:00Z");   // 09:10:00 VN

  it("A12: returns LIMIT_REACHED and minimum=null when nextMin exceeds 10^12", () => {
    const res = computeDisplayAndAvailability({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:05:00Z"),
      startPrice: 100_000n,
      increment: 10n,
      currentPrice: 999_999_999_995n,
    });
    expect(res.displayState).toBe("live");
    expect(res.bidAvailability).toBe("LIMIT_REACHED");
    expect(res.minimum).toBeNull();
  });

  it("A04: enforces half-open [startsAt, endsAt) window", () => {
    const before = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T01:59:59Z"),
      sellerId: "S",
      actorId: "B",
      leadingBidderId: null,
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: null,
      bidAmountRaw: "100000",
    });
    expect(before.ok).toBe(false);
    if (!before.ok) expect(before.code).toBe("NOT_STARTED");

    const atStart = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: startsAt,
      sellerId: "S",
      actorId: "B",
      leadingBidderId: null,
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: null,
      bidAmountRaw: "100000",
    });
    expect(atStart.ok).toBe(true);

    const atEnd = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: endsAt,
      sellerId: "S",
      actorId: "C",
      leadingBidderId: "B",
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: 100_000n,
      bidAmountRaw: "110000",
    });
    expect(atEnd.ok).toBe(false);
    if (!atEnd.ok) expect(atEnd.code).toBe("AUCTION_CLOSED");
  });

  it("A03 & A11: blocks seller self-bidding, leading bidder re-bidding, and self-moderation", () => {
    expect(canModerateAuction("S", "S")).toBe(false);
    expect(canModerateAuction("M", "S")).toBe(true);

    const sellerBid = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:01:00Z"),
      sellerId: "S",
      actorId: "S",
      leadingBidderId: null,
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: null,
      bidAmountRaw: "100000",
    });
    expect(sellerBid.ok).toBe(false);
    if (!sellerBid.ok) expect(sellerBid.code).toBe("FORBIDDEN");

    const leadingBid = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:01:00Z"),
      sellerId: "S",
      actorId: "B",
      leadingBidderId: "B",
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: 100_000n,
      bidAmountRaw: "110000",
    });
    expect(leadingBid.ok).toBe(false);
    if (!leadingBid.ok) expect(leadingBid.code).toBe("ALREADY_LEADING");
  });

  it("returns BID_TOO_LOW with exact minimum when bid is below currentPrice + increment", () => {
    const low = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:01:00Z"),
      sellerId: "S",
      actorId: "C",
      leadingBidderId: "B",
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: 115_000n,
      bidAmountRaw: "120000",
    });
    expect(low.ok).toBe(false);
    if (!low.ok) {
      expect(low.code).toBe("BID_TOO_LOW");
      expect(low.minimum).toBe("125000");
    }
    expect(PILOT_MAX_VND).toBe(1_000_000_000_000n);
  });
});

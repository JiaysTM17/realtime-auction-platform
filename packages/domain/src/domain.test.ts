import { describe, expect, it } from "vitest";
import {
  canModerateAuction,
  computeDisplayAndAvailability,
  computeNextMinimum,
  formatVnd,
  parseVndAmount,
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

  it("parseVndAmount & formatVnd validate integer bounds [1, 10^12]", () => {
    expect(parseVndAmount("1")).toBe(1n);
    expect(parseVndAmount("1000000000000")).toBe(1_000_000_000_000n);
    expect(parseVndAmount("0")).toBeNull();
    expect(parseVndAmount("-500")).toBeNull();
    expect(parseVndAmount("100.5")).toBeNull();
    expect(parseVndAmount("01000")).toBeNull();
    expect(parseVndAmount("1000000000001")).toBeNull();
    expect(formatVnd(150_000n)).toContain("đ");
    expect(computeNextMinimum(100_000n, 10_000n, null)).toBe(100_000n);
    expect(computeNextMinimum(100_000n, 10_000n, 100_000n)).toBe(110_000n);
    expect(computeNextMinimum(100_000n, 10_000n, 999_999_999_999n)).toBeNull();
  });

  it("computeDisplayAndAvailability maps all auction states accurately", () => {
    const base = {
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:05:00Z"),
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: null,
    };
    expect(computeDisplayAndAvailability({ ...base, state: "draft" })).toEqual({
      displayState: "draft",
      bidAvailability: "NOT_AVAILABLE",
      minimum: null,
    });
    expect(computeDisplayAndAvailability({ ...base, state: "review" })).toEqual({
      displayState: "review",
      bidAvailability: "NOT_AVAILABLE",
      minimum: null,
    });
    expect(computeDisplayAndAvailability({ ...base, state: "sold" })).toEqual({
      displayState: "sold",
      bidAvailability: "AUCTION_CLOSED",
      minimum: null,
    });
    expect(computeDisplayAndAvailability({ ...base, state: "expired" })).toEqual({
      displayState: "expired",
      bidAvailability: "AUCTION_CLOSED",
      minimum: null,
    });
    expect(computeDisplayAndAvailability({ ...base, state: "cancelled" })).toEqual({
      displayState: "cancelled",
      bidAvailability: "CANCELLED",
      minimum: null,
    });
    expect(
      computeDisplayAndAvailability({
        ...base,
        state: "approved",
        now: new Date("2026-12-04T01:55:00Z"),
      }),
    ).toEqual({
      displayState: "scheduled",
      bidAvailability: "NOT_STARTED",
      minimum: null,
    });
    expect(
      computeDisplayAndAvailability({
        ...base,
        state: "approved",
        now: new Date("2026-12-04T02:10:00Z"),
      }),
    ).toEqual({
      displayState: "closing",
      bidAvailability: "AUCTION_CLOSED",
      minimum: null,
    });
    expect(computeDisplayAndAvailability({ ...base, state: "approved" })).toEqual({
      displayState: "live",
      bidAvailability: "OPEN",
      minimum: "100000",
    });
  });

  it("rejects invalid bid amount formats and non-approved auction states", () => {
    const invalid = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:01:00Z"),
      sellerId: "S",
      actorId: "B",
      leadingBidderId: null,
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: null,
      bidAmountRaw: "0",
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.code).toBe("INVALID_INPUT");

    const closedState = validateBidPlacement({
      state: "cancelled",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:01:00Z"),
      sellerId: "S",
      actorId: "B",
      leadingBidderId: null,
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: null,
      bidAmountRaw: "100000",
    });
    expect(closedState.ok).toBe(false);
    if (!closedState.ok) expect(closedState.code).toBe("AUCTION_CLOSED");
  });
});

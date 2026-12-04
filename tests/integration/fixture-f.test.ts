import { describe, expect, it } from "vitest";
import { computeDisplayAndAvailability, validateBidPlacement } from "../../packages/domain/src/index.js";

describe("Fixture F — End-to-End Deterministic Expected Answers", () => {
  const startsAt = new Date("2026-12-04T02:00:00Z"); // 09:00:00 VN
  const endsAt = new Date("2026-12-04T02:10:00Z");   // 09:10:00 VN

  it("validates exact Fixture F sequence from 08:59:59 to 09:10:00", () => {
    // 08:59:59 — B gửi 100000 (k0) -> NOT_STARTED
    const r0 = validateBidPlacement({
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
    expect(r0.ok).toBe(false);
    if (!r0.ok) expect(r0.code).toBe("NOT_STARTED");

    // 09:00:00 — B gửi 100000 (k1) -> 201, B dẫn
    const r1 = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:00:00Z"),
      sellerId: "S",
      actorId: "B",
      leadingBidderId: null,
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: null,
      bidAmountRaw: "100000",
    });
    expect(r1.ok).toBe(true);

    // 09:01:00 — C gửi 115000 (k2) -> 201, C dẫn, minimum = 125000
    const r2 = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:01:00Z"),
      sellerId: "S",
      actorId: "C",
      leadingBidderId: "B",
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: 100_000n,
      bidAmountRaw: "115000",
    });
    expect(r2.ok).toBe(true);

    const snapAfterC = computeDisplayAndAvailability({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:01:00Z"),
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: 115_000n,
    });
    expect(snapAfterC.minimum).toBe("125000");

    // 09:10:00 — B gửi 125000 (k3) -> AUCTION_CLOSED
    const r3 = validateBidPlacement({
      state: "approved",
      startsAt,
      endsAt,
      now: new Date("2026-12-04T02:10:00Z"),
      sellerId: "S",
      actorId: "B",
      leadingBidderId: "C",
      startPrice: 100_000n,
      increment: 10_000n,
      currentPrice: 115_000n,
      bidAmountRaw: "125000",
    });
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.code).toBe("AUCTION_CLOSED");
  });
});

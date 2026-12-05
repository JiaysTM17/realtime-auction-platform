import { describe, expect, it } from "vitest";
import {
  ErrorResponseSchema,
  ModerationInputSchema,
  PlaceBidInputSchema,
  ResolveOrderInputSchema,
  VndAmountSchema,
} from "./index.js";

describe("@auction/contracts — Zod Schemas", () => {
  it("VndAmountSchema accepts [1, 10^12] integer strings and rejects invalid formats", () => {
    expect(VndAmountSchema.safeParse("1").success).toBe(true);
    expect(VndAmountSchema.safeParse("250000").success).toBe(true);
    expect(VndAmountSchema.safeParse("1000000000000").success).toBe(true);

    expect(VndAmountSchema.safeParse("0").success).toBe(false);
    expect(VndAmountSchema.safeParse("0100").success).toBe(false);
    expect(VndAmountSchema.safeParse("-100").success).toBe(false);
    expect(VndAmountSchema.safeParse("100.5").success).toBe(false);
    expect(VndAmountSchema.safeParse("1000000000001").success).toBe(false);
  });

  it("validates PlaceBidInputSchema, ModerationInputSchema, ResolveOrderInputSchema, and ErrorResponseSchema", () => {
    expect(PlaceBidInputSchema.safeParse({ amount: "100000" }).success).toBe(true);
    expect(PlaceBidInputSchema.safeParse({ amount: "abc" }).success).toBe(false);

    expect(
      ModerationInputSchema.safeParse({ action: "approve", expectedVersion: 1 }).success,
    ).toBe(true);
    expect(
      ModerationInputSchema.safeParse({ action: "invalid", expectedVersion: 1 }).success,
    ).toBe(false);

    expect(
      ResolveOrderInputSchema.safeParse({
        action: "complete",
        reason: "Đã giao hàng thành công",
        expectedVersion: 1,
      }).success,
    ).toBe(true);
    expect(
      ResolveOrderInputSchema.safeParse({
        action: "complete",
        reason: "ngắn",
        expectedVersion: 1,
      }).success,
    ).toBe(false);

    expect(
      ErrorResponseSchema.safeParse({
        error: {
          code: "BID_TOO_LOW",
          message: "Giá đặt quá thấp",
          minimum: "110000",
          correlationId: "corr-1",
        },
      }).success,
    ).toBe(true);
  });
});

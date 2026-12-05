import type { SseAuctionUpdatedPayload } from "@auction/contracts";
import { describe, expect, it } from "vitest";
import { applyAuctionUpdate, safeParseSseJson } from "./useAuctionStream";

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
});

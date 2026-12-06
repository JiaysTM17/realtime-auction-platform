import { describe, expect, it } from "vitest";
import { formatCountdown } from "./format";

describe("@auction/web — format utilities", () => {
  it("formatCountdown handles closed, seconds/minutes, hours, and days", () => {
    const base = Date.parse("2026-12-06T12:00:00Z");
    expect(formatCountdown("2026-12-06T11:59:00Z", base)).toBe("Đã đến giờ đóng");
    expect(formatCountdown("2026-12-06T12:05:09Z", base)).toBe("5p 09s");
    expect(formatCountdown("2026-12-06T14:03:04Z", base)).toBe("2g 03p 04s");
    expect(formatCountdown("2026-12-08T13:05:00Z", base)).toBe("2n 1g 05p");
  });
});

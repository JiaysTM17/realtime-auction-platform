import { describe, expect, it } from "vitest";
import { formatCountdown, formatVnDateTime, formatVnTime } from "./format";

describe("@auction/web — format utilities", () => {
  it("formatCountdown handles closed, seconds/minutes, hours, days, and invalid dates", () => {
    const base = Date.parse("2026-12-06T12:00:00Z");
    expect(formatCountdown("invalid-date", base)).toBe("—");
    expect(formatCountdown("2026-12-06T11:59:00Z", base)).toBe("Đã đến giờ đóng");
    expect(formatCountdown("2026-12-06T12:05:09Z", base)).toBe("5p 09s");
    expect(formatCountdown("2026-12-06T14:03:04Z", base)).toBe("2g 03p 04s");
    expect(formatCountdown("2026-12-08T13:05:00Z", base)).toBe("2n 1g 05p");
  });

  it("formatVnDateTime and formatVnTime format ISO timestamps in Asia/Ho_Chi_Minh", () => {
    const iso = "2026-12-06T12:34:56Z"; // 19:34:56 UTC+7
    expect(formatVnTime(iso)).toContain("19:34:56");
    expect(formatVnDateTime(iso)).toContain("19:34:56");
  });
});

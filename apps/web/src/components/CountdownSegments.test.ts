import { describe, expect, it } from "vitest";
import { getCountdownParts } from "./CountdownSegments";

describe("getCountdownParts", () => {
  it("computes days, hours, minutes, seconds and marks urgency under 5 minutes", () => {
    const now = Date.parse("2026-12-09T10:00:00Z");
    const longEnd = new Date(now + (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000).toISOString();
    expect(getCountdownParts(longEnd, now)).toEqual({
      totalSeconds: 183845,
      days: 2,
      hours: 3,
      minutes: 4,
      seconds: 5,
      isUrgent: false,
      isEnded: false,
    });

    const urgentEnd = new Date(now + 125 * 1000).toISOString();
    expect(getCountdownParts(urgentEnd, now)).toEqual({
      totalSeconds: 125,
      days: 0,
      hours: 0,
      minutes: 2,
      seconds: 5,
      isUrgent: true,
      isEnded: false,
    });
  });

  it("returns ended state when deadline passed or invalid", () => {
    const now = Date.parse("2026-12-09T10:00:00Z");
    expect(getCountdownParts("2026-12-09T09:59:00Z", now).isEnded).toBe(true);
    expect(getCountdownParts("not-a-date", now).isEnded).toBe(true);
  });
});

export interface CountdownParts {
  totalSeconds: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isUrgent: boolean;
  isEnded: boolean;
}

export function getCountdownParts(endsAtIso: string, nowMs: number): CountdownParts {
  const endMs = Date.parse(endsAtIso);
  if (Number.isNaN(endMs)) {
    return { totalSeconds: 0, days: 0, hours: 0, minutes: 0, seconds: 0, isUrgent: false, isEnded: true };
  }
  const totalSeconds = Math.max(0, Math.floor((endMs - nowMs) / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    totalSeconds,
    days,
    hours,
    minutes,
    seconds,
    isUrgent: totalSeconds > 0 && totalSeconds <= 300,
    isEnded: totalSeconds === 0,
  };
}

export function CountdownSegments({
  endsAt,
  nowMs,
  displayState,
}: {
  endsAt: string;
  nowMs: number;
  displayState: string;
}) {
  const parts = getCountdownParts(endsAt, nowMs);
  const isFinal = displayState === "sold" || displayState === "expired" || displayState === "cancelled";

  if (isFinal || parts.isEnded) {
    return (
      <div className="countdown-ended">
        {displayState === "sold"
          ? "Phiên đã chốt bán"
          : displayState === "cancelled"
            ? "Phiên đã hủy"
            : displayState === "expired"
              ? "Phiên đã hết hạn"
              : "Đã đến giờ đóng phiên"}
      </div>
    );
  }

  const cells =
    parts.days > 0
      ? [
          { value: String(parts.days).padStart(2, "0"), label: "Ngày" },
          { value: String(parts.hours).padStart(2, "0"), label: "Giờ" },
          { value: String(parts.minutes).padStart(2, "0"), label: "Phút" },
          { value: String(parts.seconds).padStart(2, "0"), label: "Giây" },
        ]
      : [
          { value: String(parts.hours).padStart(2, "0"), label: "Giờ" },
          { value: String(parts.minutes).padStart(2, "0"), label: "Phút" },
          { value: String(parts.seconds).padStart(2, "0"), label: "Giây" },
        ];

  return (
    <div className={`countdown-grid ${parts.isUrgent || displayState === "closing" ? "urgent" : ""}`}>
      {cells.map((c) => (
        <div key={c.label} className="countdown-cell">
          <span className="countdown-num mono">{c.value}</span>
          <span className="countdown-unit">{c.label}</span>
        </div>
      ))}
    </div>
  );
}

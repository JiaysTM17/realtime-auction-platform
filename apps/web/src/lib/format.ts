export function formatCountdown(endsAtIso: string, nowMs: number): string {
  const endMs = Date.parse(endsAtIso);
  if (Number.isNaN(endMs)) return "—";
  const diff = Math.max(0, Math.floor((endMs - nowMs) / 1000));
  if (diff === 0) return "Đã đến giờ đóng";
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  if (d > 0) return `${d}n ${h}g ${String(m).padStart(2, "0")}p`;
  if (h > 0) return `${h}g ${String(m).padStart(2, "0")}p ${String(s).padStart(2, "0")}s`;
  return `${m}p ${String(s).padStart(2, "0")}s`;
}

export function formatVnDateTime(iso: string): string {
  return new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

export function formatVnTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

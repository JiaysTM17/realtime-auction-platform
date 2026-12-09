import type { BidRecord } from "@auction/contracts";
import { formatVnd } from "@auction/domain";

interface Props {
  bids: BidRecord[];
  startPrice: string;
  currentPrice: string | null;
}

export function BidProgressionChart({ bids, startPrice, currentPrice }: Props) {
  const ordered = [...bids].reverse();
  const startNum = Number(startPrice);
  const currentNum = Number(currentPrice ?? startPrice);
  const growthPct =
    startNum > 0 && currentNum > startNum
      ? (((currentNum - startNum) / startNum) * 100).toFixed(1)
      : "0.0";

  if (ordered.length === 0) {
    return (
      <div className="chart-empty">
        <p className="muted" style={{ margin: 0 }}>
          Chưa có dữ liệu biến động giá. Biểu đồ sẽ tự động cập nhật ngay khi có lượt đặt giá đầu tiên.
        </p>
      </div>
    );
  }

  const values = [startNum, ...ordered.map((b) => Number(b.amount))];
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(1, maxVal - minVal);
  const width = 560;
  const height = 170;
  const padX = 18;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = values.map((v, i) => {
    const x = padX + (values.length === 1 ? innerW / 2 : (i / (values.length - 1)) * innerW);
    const y = padY + innerH - ((v - minVal) / span) * innerH;
    return { x, y, v, label: i === 0 ? "Khởi điểm" : ordered[i - 1]?.bidderAlias ?? `#${i}` };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath =
    `M ${points[0]!.x.toFixed(1)},${(padY + innerH).toFixed(1)} ` +
    points.map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") +
    ` L ${points[points.length - 1]!.x.toFixed(1)},${(padY + innerH).toFixed(1)} Z`;

  return (
    <div className="bid-chart-wrap">
      <div className="bid-chart-stats">
        <div className="bid-stat-box">
          <span className="price-label">Giá khởi điểm</span>
          <strong className="mono">{formatVnd(startPrice)}</strong>
        </div>
        <div className="bid-stat-box">
          <span className="price-label">Giá dẫn đầu</span>
          <strong className="mono">{formatVnd(currentPrice ?? startPrice)}</strong>
        </div>
        <div className="bid-stat-box">
          <span className="price-label">Biên độ tăng</span>
          <strong className="mono" style={{ color: "var(--live)" }}>
            +{growthPct}%
          </strong>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="bid-chart-svg"
        role="img"
        aria-label="Biểu đồ biến động giá theo thời gian"
      >
        <defs>
          <linearGradient id="aureliaBidArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#9a742c" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#9a742c" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#e5dfd3" strokeDasharray="3 4" />
        <line x1={padX} y1={padY + innerH / 2} x2={width - padX} y2={padY + innerH / 2} stroke="#e5dfd3" strokeDasharray="3 4" />
        <line x1={padX} y1={padY + innerH} x2={width - padX} y2={padY + innerH} stroke="#d5cdbd" />
        <path d={areaPath} fill="url(#aureliaBidArea)" />
        <polyline fill="none" stroke="#9a742c" strokeWidth="2.5" strokeLinejoin="round" points={polyline} />
        {points.map((p, idx) => (
          <circle
            key={`${p.x}-${idx}`}
            cx={p.x}
            cy={p.y}
            r={idx === points.length - 1 ? 5 : 3.5}
            fill={idx === points.length - 1 ? "#0f766e" : "#9a742c"}
            stroke="#ffffff"
            strokeWidth="1.5"
          />
        ))}
      </svg>
    </div>
  );
}

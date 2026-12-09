export function LotPlaceholder({
  lotId,
  title,
  compact = false,
}: {
  lotId: string;
  title?: string;
  compact?: boolean;
}) {
  const shortLot = lotId.slice(0, 6).toUpperCase();
  return (
    <div className={`lot-plate ${compact ? "lot-plate-compact" : ""}`} aria-hidden="true">
      <div className="lot-plate-frame">
        <span className="lot-plate-kicker">AURELIA ARCHIVE</span>
        <span className="lot-plate-code mono">LOT #{shortLot}</span>
        {title && !compact && <span className="lot-plate-title">{title}</span>}
      </div>
    </div>
  );
}

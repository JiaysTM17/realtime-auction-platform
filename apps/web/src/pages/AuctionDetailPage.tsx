import type { OrderRecord, PlaceBidResponse } from "@auction/contracts";
import { formatVnd } from "@auction/domain";
import { useEffect, useRef, useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";
import { BidProgressionChart } from "../components/BidProgressionChart";
import { CountdownSegments } from "../components/CountdownSegments";
import { LotPlaceholder } from "../components/LotPlaceholder";
import { getAuctionBadgeMeta, StatusBadge } from "../components/StatusBadge";
import { useAuctionStream } from "../hooks/useAuctionStream";
import { formatVnDateTime, formatVnTime } from "../lib/format";
import { useWatchlist } from "../lib/watchlist";

interface Props {
  auctionId: string;
  currentUserId: string;
  onBack: () => void;
}

export function AuctionDetailPage({ auctionId, currentUserId, onBack }: Props) {
  const { snapshot, bids, hasMoreBids, loadingMoreBids, loadMoreBids, streamStatus } = useAuctionStream(auctionId);
  const [amountInput, setAmountInput] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [myLatestBid, setMyLatestBid] = useState<PlaceBidResponse | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wonOrder, setWonOrder] = useState<OrderRecord | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [copiedId, setCopiedId] = useState(false);
  const [dossierTab, setDossierTab] = useState<"overview" | "bids" | "chart" | "rules">("overview");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [pricePulse, setPricePulse] = useState(false);
  const { isWatched, toggleWatch } = useWatchlist();

  const pendingKeyRef = useRef<string | null>(null);
  const bidBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevVersionRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveImageIdx(0);
    setMyLatestBid(null);
    setWonOrder(null);
    setStatusMessage(null);
    setErrorMessage(null);
    prevVersionRef.current = null;
  }, [auctionId]);

  useEffect(() => {
    if (!snapshot) return;
    if (prevVersionRef.current !== null && snapshot.version > prevVersionRef.current) {
      setPricePulse(true);
      const t = setTimeout(() => setPricePulse(false), 900);
      prevVersionRef.current = snapshot.version;
      return () => clearTimeout(t);
    }
    prevVersionRef.current = snapshot.version;
    return undefined;
  }, [snapshot?.version, snapshot]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!snapshot?.title) return;
    document.title = `${snapshot.title} — Aurelia Auction`;
    return () => {
      document.title = "Aurelia Auction — Sàn Đấu giá Thời gian thực";
    };
  }, [snapshot?.title]);

  useEffect(() => {
    if (snapshot?.state === "sold") {
      void apiFetch<{ items: OrderRecord[] }>(`/v1/me/orders?auctionId=${auctionId}`)
        .then((res) => {
          const mine = res.items.find((o) => o.buyerId === currentUserId);
          setWonOrder(mine ?? null);
        })
        .catch(() => setWonOrder(null));
    }
  }, [snapshot?.state, auctionId, currentUserId]);

  useEffect(() => {
    if (modalOpen) {
      confirmBtnRef.current?.focus();
    }
  }, [modalOpen]);

  if (!snapshot) {
    return (
      <main className="container">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <button type="button" className="btn-ghost" onClick={onBack}>
            ← Quay lại danh mục
          </button>
          <span className={streamStatus === "revoked" ? "badge badge-cancelled" : "badge badge-closing"}>
            {streamStatus === "revoked" ? "Phiên kết nối đã hết hạn" : "Đang kết nối phòng đấu giá..."}
          </span>
        </div>
        {streamStatus === "revoked" ? (
          <div role="alert" className="card alert-error">
            Phiên kết nối đã bị thu hồi hoặc hết hạn. Vui lòng quay lại danh mục và đăng nhập lại.
          </div>
        ) : (
          <div className="auction-layout" role="status" aria-label="Đang tải thông tin phòng đấu giá">
            <div>
              <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="skeleton-line" style={{ width: "30%" }} />
                <div className="skeleton-line" style={{ width: "75%", height: 28 }} />
                <div className="skeleton-line" style={{ width: "50%" }} />
                <div className="skeleton-line" style={{ width: "100%", height: 260, borderRadius: 10 }} />
              </div>
            </div>
            <div className="sticky-console">
              <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="skeleton-line" style={{ width: "45%" }} />
                <div className="skeleton-line" style={{ width: "70%", height: 34 }} />
                <div className="skeleton-line" style={{ width: "100%" }} />
                <div className="skeleton-line" style={{ width: "100%", height: 42 }} />
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  const isLeading = myLatestBid !== null && snapshot.leadingBidId === myLatestBid.bidId;
  const canBid = snapshot.bidAvailability === "OPEN" && streamStatus === "connected" && !submitting;

  const quickIncrements = snapshot.minimum
    ? [
        { label: "Tối thiểu", val: BigInt(snapshot.minimum) },
        { label: "+1 bước", val: BigInt(snapshot.minimum) + BigInt(snapshot.increment) },
        { label: "+2 bước", val: BigInt(snapshot.minimum) + BigInt(snapshot.increment) * 2n },
        { label: "+5 bước", val: BigInt(snapshot.minimum) + BigInt(snapshot.increment) * 5n },
      ]
    : [];

  const stageOrder = ["scheduled", "live", "closing", "ended"] as const;
  const currentStageKey =
    snapshot.displayState === "scheduled"
      ? "scheduled"
      : snapshot.displayState === "live"
        ? "live"
        : snapshot.displayState === "closing"
          ? "closing"
          : "ended";
  const currentStageIdx = stageOrder.indexOf(currentStageKey);
  const stageLabels: Record<(typeof stageOrder)[number], string> = {
    scheduled: "1. Sắp mở",
    live: "2. Đang nhận giá",
    closing: "3. Đang chốt",
    ended:
      snapshot.displayState === "sold"
        ? "4. Đã chốt bán"
        : snapshot.displayState === "cancelled"
          ? "4. Đã hủy"
          : "4. Kết thúc",
  };

  const closeModal = () => {
    setModalOpen(false);
    // Trả focus về nút "Đặt giá" ban đầu theo chuẩn WCAG 2.2 AA (A10)
    requestAnimationFrame(() => bidBtnRef.current?.focus());
  };

  const handleConfirmBid = async () => {
    const cleanDigits = amountInput.replace(/\D/g, "");
    if (!pendingKeyRef.current) {
      pendingKeyRef.current = crypto.randomUUID();
    }
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage("Đang kiểm tra lệnh...");

    try {
      const res = await apiFetch<PlaceBidResponse>(`/v1/auctions/${auctionId}/bids`, {
        method: "POST",
        idempotencyKey: pendingKeyRef.current,
        body: JSON.stringify({ amount: cleanDigits }),
      });
      pendingKeyRef.current = null;
      setMyLatestBid(res);
      setModalOpen(false);

      if (snapshot.version > res.version) {
        setStatusMessage(`Đã ghi nhận ${formatVnd(res.amount)}, nhưng hiện có giá cao hơn.`);
      } else {
        setStatusMessage(`Đã ghi nhận ${formatVnd(res.amount)}.`);
      }
      requestAnimationFrame(() => bidBtnRef.current?.focus());
    } catch (err) {
      if (err instanceof ApiClientError) {
        pendingKeyRef.current = null;
        setModalOpen(false);
        setErrorMessage(err.payload.message);
        if (err.payload.minimum) {
          setAmountInput(err.payload.minimum);
        }
        requestAnimationFrame(() => bidBtnRef.current?.focus());
      } else {
        // Mất phản hồi mạng: giữ nguyên pendingKeyRef để retry an toàn cùng Idempotency-Key
        setErrorMessage("Mất kết nối mạng. Bấm xác nhận lại để kiểm tra lệnh với cùng mã giao dịch.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="container">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="btn-ghost" onClick={onBack}>
            ← Quay lại danh mục
          </button>
          <span className="muted mono" style={{ fontSize: "0.82rem" }}>
            LOT #{snapshot.id.slice(0, 6).toUpperCase()}
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className={isWatched(snapshot.id) ? "btn-primary" : "btn-ghost"}
            style={{ padding: "6px 12px", fontSize: "0.8rem" }}
            aria-pressed={isWatched(snapshot.id)}
            onClick={() => toggleWatch(snapshot.id)}
          >
            {isWatched(snapshot.id) ? "♥ Đang theo dõi" : "♡ Theo dõi lô"}
          </button>
          <span
            className={
              streamStatus === "connected"
                ? "badge badge-live"
                : streamStatus === "revoked"
                  ? "badge badge-cancelled"
                  : "badge badge-closing"
            }
          >
            {streamStatus === "connected" && <span className="live-dot" aria-hidden="true" />}
            {streamStatus === "connected"
              ? "Kết nối trực tiếp (SSE)"
              : streamStatus === "revoked"
                ? "Phiên kết nối đã hết hạn"
                : "Đang đồng bộ lại dữ liệu..."}
          </span>
        </div>
      </div>

      <div className="stage-stepper" aria-label="Tiến trình phiên đấu giá">
        {stageOrder.map((key, idx) => {
          const stepClass =
            idx < currentStageIdx ? "stage-step done" : idx === currentStageIdx ? "stage-step current" : "stage-step";
          return (
            <div key={key} className={stepClass}>
              <span className="stage-step-dot" aria-hidden="true" />
              <span>{stageLabels[key]}</span>
            </div>
          );
        })}
      </div>

      <div className="auction-layout">
        <div>
          {/* Vùng 1: Đầu trang & Ảnh */}
          <header className="card">
            <div className="auction-meta-row" style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span className="brand-kicker" style={{ marginBottom: 0 }}>
                  LOT #{snapshot.id.slice(0, 8).toUpperCase()}
                </span>
                <StatusBadge meta={getAuctionBadgeMeta(snapshot.displayState)} />
              </div>
              <button
                type="button"
                className="btn-ghost"
                style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                onClick={() => {
                  void navigator.clipboard?.writeText(snapshot.id);
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 1800);
                }}
              >
                {copiedId ? "Đã sao chép mã" : "Sao chép mã phiên"}
              </button>
            </div>
            <h1>{snapshot.title}</h1>
            <p className="muted">
              Người bán: <strong>{snapshot.sellerAlias}</strong> · Phiên bản dữ liệu v{snapshot.version}
            </p>
            {snapshot.displayState === "cancelled" && (
              <div role="alert" className="banner-alert">
                Phiên đấu giá đã bị hủy: {snapshot.publicCancelReason}
              </div>
            )}
            {snapshot.imageIds.length > 0 ? (
              <div className="gallery-stage-dark">
                <div
                  className="gallery-stage"
                  style={{ marginTop: 0 }}
                  tabIndex={snapshot.imageIds.length > 1 ? 0 : undefined}
                  aria-label={snapshot.imageIds.length > 1 ? "Thư viện ảnh sản phẩm, dùng phím mũi tên trái phải để chuyển ảnh" : undefined}
                  onKeyDown={(e) => {
                    if (snapshot.imageIds.length <= 1) return;
                    if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      setActiveImageIdx((prev) => (prev - 1 + snapshot.imageIds.length) % snapshot.imageIds.length);
                    } else if (e.key === "ArrowRight") {
                      e.preventDefault();
                      setActiveImageIdx((prev) => (prev + 1) % snapshot.imageIds.length);
                    }
                  }}
                >
                  <img
                    className="gallery-hero"
                    src={`/v1/images/${snapshot.imageIds[activeImageIdx] ?? snapshot.imageIds[0]}`}
                    alt={snapshot.title}
                    onClick={() => setLightboxOpen(true)}
                  />
                  <button
                    type="button"
                    className="gallery-zoom-btn"
                    onClick={() => setLightboxOpen(true)}
                  >
                    Phóng to ảnh
                  </button>
                  {snapshot.imageIds.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="gallery-nav-btn prev"
                        aria-label="Ảnh trước"
                        onClick={() =>
                          setActiveImageIdx((prev) => (prev - 1 + snapshot.imageIds.length) % snapshot.imageIds.length)
                        }
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        className="gallery-nav-btn next"
                        aria-label="Ảnh tiếp theo"
                        onClick={() => setActiveImageIdx((prev) => (prev + 1) % snapshot.imageIds.length)}
                      >
                        →
                      </button>
                      <span className="gallery-counter mono">
                        {activeImageIdx + 1} / {snapshot.imageIds.length}
                      </span>
                    </>
                  )}
                </div>
                {snapshot.imageIds.length > 1 && (
                  <div className="gallery-thumbs">
                    {snapshot.imageIds.map((imgId, idx) => (
                      <button
                        key={imgId}
                        type="button"
                        aria-label={`Xem ảnh ${idx + 1}`}
                        aria-pressed={idx === activeImageIdx}
                        className={`gallery-thumb-btn ${idx === activeImageIdx ? "active" : ""}`}
                        onClick={() => setActiveImageIdx(idx)}
                      >
                        <img src={`/v1/images/${imgId}`} alt={`${snapshot.title} (${idx + 1})`} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ marginTop: 14 }}>
                <LotPlaceholder lotId={snapshot.id} title={snapshot.title} />
              </div>
            )}
          </header>

          {/* Vùng 5: Hồ sơ Lô hàng theo Tab (Mô tả / Lịch sử giá / Biểu đồ / Quy định) */}
          <section className="card">
            <div className="dossier-tabs" role="tablist" aria-label="Hồ sơ lô hàng">
              {[
                { key: "overview", label: "Thông tin & Mô tả" },
                { key: "bids", label: `Lịch sử đặt giá (${bids.length})` },
                { key: "chart", label: "Biểu đồ biến động giá" },
                { key: "rules", label: "Quy định sàn" },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={dossierTab === t.key}
                  className={dossierTab === t.key ? "btn-active" : "btn-ghost"}
                  style={{ padding: "7px 13px", fontSize: "0.84rem" }}
                  onClick={() => setDossierTab(t.key as typeof dossierTab)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {dossierTab === "overview" && (
              <div>
                <h2 style={{ fontSize: "1.18rem", marginBottom: 10 }}>Mô tả &amp; Xuất xứ lô hàng</h2>
                <p style={{ lineHeight: 1.7, whiteSpace: "pre-line", marginTop: 0 }}>{snapshot.description}</p>
                <div className="bid-chart-stats" style={{ marginTop: 16 }}>
                  <div className="bid-stat-box">
                    <span className="price-label">Người bán xác thực</span>
                    <strong>{snapshot.sellerAlias}</strong>
                  </div>
                  <div className="bid-stat-box">
                    <span className="price-label">Giá khởi điểm</span>
                    <strong className="mono">{formatVnd(snapshot.startPrice)}</strong>
                  </div>
                  <div className="bid-stat-box">
                    <span className="price-label">Bước giá tối thiểu</span>
                    <strong className="mono">{formatVnd(snapshot.increment)}</strong>
                  </div>
                </div>
              </div>
            )}

            {dossierTab === "bids" && (
              <div>
                <div className="section-header" style={{ marginBottom: 12 }}>
                  <h2 style={{ marginBottom: 0, fontSize: "1.18rem" }}>Sổ lệnh đặt giá ẩn danh</h2>
                  {bids.length > 0 && (
                    <span className="muted mono" style={{ fontSize: "0.82rem" }}>
                      {bids.length} lượt đã tải
                    </span>
                  )}
                </div>
                {bids.length === 0 ? (
                  <p className="muted">Chưa có lượt đặt giá nào. Hãy là người mở giá đầu tiên.</p>
                ) : (
                  <ul className="bid-feed">
                    {bids.map((b, idx) => {
                      const prevBid = bids[idx + 1];
                      const delta = prevBid ? BigInt(b.amount) - BigInt(prevBid.amount) : 0n;
                      return (
                        <li key={b.bidId} className={idx === 0 ? "bid-leading" : undefined}>
                          <span>
                            <span className="muted mono" style={{ marginRight: 8, fontSize: "0.78rem" }}>
                              #{idx + 1}
                            </span>
                            <strong>{b.bidderAlias}</strong>
                            {idx === 0 && (
                              <span className="badge badge-live" style={{ marginLeft: 8 }}>
                                Dẫn đầu
                              </span>
                            )}
                            {myLatestBid?.bidId === b.bidId && (
                              <span className="badge badge-scheduled" style={{ marginLeft: 6 }}>
                                Của bạn
                              </span>
                            )}
                          </span>
                          <span className="mono" style={{ fontWeight: 700 }}>
                            {formatVnd(b.amount)}
                            {delta > 0n && <span className="bid-delta">+{formatVnd(delta)}</span>}
                          </span>
                          <span className="muted" style={{ fontSize: "0.8rem" }}>
                            {formatVnTime(b.acceptedAt)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {hasMoreBids && (
                  <div style={{ textAlign: "center", marginTop: 14 }}>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={loadingMoreBids}
                      onClick={() => void loadMoreBids()}
                    >
                      {loadingMoreBids ? "Đang tải..." : "Xem thêm lịch sử đặt giá"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {dossierTab === "chart" && (
              <div>
                <h2 style={{ fontSize: "1.18rem", marginBottom: 12 }}>Biểu đồ biến động giá theo phiên</h2>
                <BidProgressionChart
                  bids={bids}
                  startPrice={snapshot.startPrice}
                  currentPrice={snapshot.currentPrice}
                />
              </div>
            )}

            {dossierTab === "rules" && (
              <div>
                <h2 style={{ fontSize: "1.18rem", marginBottom: 10 }}>Quy định Phòng Đấu Giá Aurelia</h2>
                <ul className="rules-list">
                  <li>
                    <strong>Giờ đóng cố định:</strong> Phiên đóng chính xác vào{" "}
                    <span className="mono">{formatVnDateTime(snapshot.endsAt)}</span> (UTC+7). Lệnh gửi sau thời điểm
                    này sẽ bị hệ thống từ chối tự động.
                  </li>
                  <li>
                    <strong>Khớp lệnh nguyên tử &amp; Idempotency:</strong> Mỗi lệnh đặt giá đi kèm mã giao dịch duy nhất
                    để đảm bảo không bao giờ bị ghi nhận trùng lặp khi mạng chập chờn.
                  </li>
                  <li>
                    <strong>Nguyên tắc bước giá:</strong> Mức đặt hợp lệ tiếp theo tối thiểu bằng{" "}
                    <span className="mono">{formatVnd(snapshot.minimum ?? snapshot.startPrice)}</span> (tăng tối thiểu{" "}
                    <span className="mono">{formatVnd(snapshot.increment)}</span> mỗi bước).
                  </li>
                  <li>
                    <strong>Bảo mật danh tính:</strong> Toàn bộ người tham gia hiển thị bằng bí danh ẩn danh trong sổ
                    lệnh công khai.
                  </li>
                </ul>
              </div>
            )}
          </section>
        </div>

        <div className="sticky-console">
          {/* Vùng 2: Bảng Đồng hồ & Giá dẫn đầu (Dark Saleroom Header) */}
          <section className={`console-hero ${pricePulse ? "price-flash" : ""}`}>
            <div className="auction-meta-row" style={{ marginBottom: 8 }}>
              <span className="price-label" style={{ marginBottom: 0 }}>
                {snapshot.currentPrice ? "Giá dẫn đầu hiện tại" : "Giá khởi điểm"}
              </span>
              <StatusBadge meta={getAuctionBadgeMeta(snapshot.displayState)} />
            </div>
            <span className="price-value-lg">{formatVnd(snapshot.currentPrice ?? snapshot.startPrice)}</span>
            {snapshot.currentPrice && BigInt(snapshot.currentPrice) > BigInt(snapshot.startPrice) && (
              <span className="mono" style={{ fontSize: "0.76rem", color: "#5eead4", display: "block", marginTop: 4 }}>
                +{(((Number(snapshot.currentPrice) - Number(snapshot.startPrice)) / Number(snapshot.startPrice)) * 100).toFixed(1)}% so với giá khởi điểm
              </span>
            )}

            <CountdownSegments endsAt={snapshot.endsAt} nowMs={nowMs} displayState={snapshot.displayState} />

            <div className="console-metrics-grid">
              <div>
                <span className="muted" style={{ color: "rgba(244,239,230,0.65)", fontSize: "0.75rem" }}>
                  Bước giá tối thiểu
                </span>
                <strong className="mono">{formatVnd(snapshot.increment)}</strong>
              </div>
              <div>
                <span className="muted" style={{ color: "rgba(244,239,230,0.65)", fontSize: "0.75rem" }}>
                  Mức đặt hợp lệ tiếp theo
                </span>
                <strong className="mono" style={{ color: "var(--gold-bright)" }}>
                  {snapshot.minimum ? formatVnd(snapshot.minimum) : "—"}
                </strong>
              </div>
              <div>
                <span className="muted" style={{ color: "rgba(244,239,230,0.65)", fontSize: "0.75rem" }}>
                  Số lượt đặt đã tải
                </span>
                <strong className="mono">{bids.length} lượt</strong>
              </div>
              <div>
                <span className="muted" style={{ color: "rgba(244,239,230,0.65)", fontSize: "0.75rem" }}>
                  Đóng lúc (UTC+7)
                </span>
                <strong className="mono" style={{ fontSize: "0.76rem" }}>
                  {formatVnDateTime(snapshot.endsAt)}
                </strong>
              </div>
            </div>
            {snapshot.displayState === "scheduled" && (
              <p style={{ marginTop: 10, marginBottom: 0, fontSize: "0.8rem", color: "var(--gold-bright)" }}>
                Mở nhận giá lúc: {formatVnDateTime(snapshot.startsAt)} (Giờ VN)
              </p>
            )}
          </section>

          {/* Vùng 4: Phản hồi trạng thái (ARIA Live) */}
          {(streamStatus === "syncing" ||
            streamStatus === "revoked" ||
            snapshot.displayState === "closing" ||
            snapshot.displayState === "sold" ||
            snapshot.displayState === "expired" ||
            (isLeading && snapshot.displayState === "live") ||
            wonOrder ||
            statusMessage ||
            errorMessage) && (
            <section aria-live="polite" role="status" className="card">
              {streamStatus === "revoked" && (
                <p role="alert" className="alert-error">
                  Phiên kết nối đã bị thu hồi hoặc hết hạn. Vui lòng đăng nhập lại để tiếp tục.
                </p>
              )}
              {streamStatus === "syncing" && (
                <p role="alert" className="alert-error">
                  Đang đồng bộ lại dữ liệu... Thao tác đặt giá tạm khóa.
                </p>
              )}
              {snapshot.displayState === "closing" && <p className="muted">Đang chốt kết quả...</p>}
              {snapshot.displayState === "sold" && !wonOrder && (
                <p className="muted">
                  Phiên đấu giá đã kết thúc — Chốt bán ở mức{" "}
                  <strong className="mono">{formatVnd(snapshot.currentPrice ?? snapshot.startPrice)}</strong>.
                </p>
              )}
              {snapshot.displayState === "expired" && (
                <p className="muted">Phiên đấu giá đã hết hạn mà chưa có lượt đặt giá hợp lệ.</p>
              )}
              {isLeading && snapshot.displayState === "live" && (
                <p className="alert-box alert-success">
                  Bạn đang dẫn đầu với mức {formatVnd(snapshot.currentPrice ?? "0")}
                </p>
              )}
              {wonOrder && (
                <p className="alert-box alert-success">
                  Chúc mừng! Bạn đã thắng phiên này với giá {formatVnd(wonOrder.finalAmount)} (Mã đơn: {wonOrder.id})
                </p>
              )}
              {statusMessage && <p className="alert-box alert-success">{statusMessage}</p>}
              {errorMessage && (
                <p role="alert" className="alert-error">
                  {errorMessage}
                </p>
              )}
            </section>
          )}

          {/* Vùng 3: Thao tác Đặt giá */}
          <section className="card">
            <h2 style={{ fontSize: "1.15rem", marginBottom: 10 }}>Đặt giá trực tiếp</h2>
            {snapshot.bidAvailability !== "OPEN" && (
              <p className="muted" style={{ marginTop: 0 }}>
                {snapshot.bidAvailability === "NOT_STARTED"
                  ? "Phiên chưa đến giờ mở nhận giá."
                  : snapshot.bidAvailability === "CANCELLED"
                    ? "Phiên đã bị hủy."
                    : snapshot.bidAvailability === "LIMIT_REACHED"
                      ? "Giá đã đạt trần giới hạn Pilot."
                      : "Phiên hiện không mở nhận giá."}
              </p>
            )}
            {quickIncrements.length > 0 && (
              <div className="quick-bids">
                {quickIncrements.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    aria-pressed={amountInput.replace(/\D/g, "") === q.val.toString()}
                    className={amountInput.replace(/\D/g, "") === q.val.toString() ? "btn-active" : "btn-ghost"}
                    disabled={!canBid}
                    onClick={() => {
                      setAmountInput(q.val.toString());
                      if (errorMessage) setErrorMessage(null);
                    }}
                  >
                    {q.label} ({formatVnd(q.val)})
                  </button>
                ))}
              </div>
            )}
            <label htmlFor="bid-amount">Số tiền đặt (VND)</label>
            {(() => {
              const cleanDigits = amountInput.replace(/\D/g, "");
              const isBelowMinimum = Boolean(
                cleanDigits && snapshot.minimum && BigInt(cleanDigits) < BigInt(snapshot.minimum),
              );
              const canOpenConfirm = canBid && Boolean(cleanDigits) && !isBelowMinimum;
              return (
                <>
                  <input
                    id="bid-amount"
                    type="text"
                    inputMode="numeric"
                    className="mono"
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canOpenConfirm) {
                        e.preventDefault();
                        setModalOpen(true);
                      }
                    }}
                    placeholder={snapshot.minimum ?? "Nhập số tiền"}
                    disabled={!canBid}
                    style={{ marginBottom: 6 }}
                  />
                  {cleanDigits && (
                    <p className="muted mono" style={{ marginTop: 0, marginBottom: isBelowMinimum ? 6 : 12, fontSize: "0.82rem" }}>
                      Giá trị đọc: <strong>{formatVnd(cleanDigits)}</strong>
                    </p>
                  )}
                  {isBelowMinimum && snapshot.minimum && (
                    <p role="alert" style={{ color: "var(--danger)", fontSize: "0.82rem", fontWeight: 600, marginTop: 0, marginBottom: 12 }}>
                      Số tiền thấp hơn mức tối thiểu ({formatVnd(snapshot.minimum)}).
                    </p>
                  )}
                  <button
                    ref={bidBtnRef}
                    type="button"
                    className="btn-primary"
                    style={{ width: "100%" }}
                    disabled={!canOpenConfirm}
                    onClick={() => setModalOpen(true)}
                  >
                    Đặt giá ngay
                  </button>
                </>
              );
            })()}
            {bids.length > 0 && (
              <div className="mini-tape">
                <span className="price-label" style={{ marginBottom: 0 }}>
                  Diễn biến mới nhất
                </span>
                <ul className="mini-tape-list">
                  {bids.slice(0, 3).map((b, idx) => (
                    <li key={b.bidId}>
                      <span>
                        <strong>{b.bidderAlias}</strong>
                        {idx === 0 ? " (Dẫn đầu)" : ""}
                      </span>
                      <span className="mono" style={{ fontWeight: 700 }}>
                        {formatVnd(b.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Lightbox phóng to ảnh */}
      {lightboxOpen && snapshot.imageIds.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh phóng to"
          className="lightbox-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setLightboxOpen(false);
          }}
        >
          <img
            className="lightbox-img"
            src={`/v1/images/${snapshot.imageIds[activeImageIdx] ?? snapshot.imageIds[0]}`}
            alt={snapshot.title}
          />
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            {snapshot.imageIds.length > 1 && (
              <>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ color: "#fff", borderColor: "rgba(255,255,255,0.35)" }}
                  onClick={() =>
                    setActiveImageIdx((prev) => (prev - 1 + snapshot.imageIds.length) % snapshot.imageIds.length)
                  }
                >
                  ← Ảnh trước
                </button>
                <span className="mono" style={{ color: "#fff", fontSize: "0.85rem" }}>
                  {activeImageIdx + 1} / {snapshot.imageIds.length}
                </span>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ color: "#fff", borderColor: "rgba(255,255,255,0.35)" }}
                  onClick={() => setActiveImageIdx((prev) => (prev + 1) % snapshot.imageIds.length)}
                >
                  Ảnh sau →
                </button>
              </>
            )}
            <button
              type="button"
              className="btn-primary"
              onClick={() => setLightboxOpen(false)}
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Hộp xác nhận 2 bước (WCAG 2.2 AA Focus Restore) */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) closeModal();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !submitting) closeModal();
          }}
        >
          <div className="modal-box">
            <span className="brand-kicker">Xác nhận giao dịch</span>
            <h2 id="confirm-title">Xác nhận đặt giá</h2>
            <p>
              Món hàng: <strong>{snapshot.title}</strong>
            </p>
            <div className="price-block" style={{ margin: "12px 0" }}>
              <span className="price-label">Số tiền đặt cam kết</span>
              <span className="price-value">{formatVnd(amountInput.replace(/\D/g, "") || "0")}</span>
            </div>
            <p className="muted">Giờ đóng cố định. Lệnh đến sau giờ đóng sẽ bị từ chối.</p>
            {errorMessage && (
              <p role="alert" className="alert-error">
                {errorMessage}
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={closeModal} disabled={submitting}>
                Hủy
              </button>
              <button
                ref={confirmBtnRef}
                type="button"
                className="btn-primary"
                onClick={() => void handleConfirmBid()}
                disabled={submitting}
              >
                {submitting ? "Đang gửi..." : "Xác nhận đặt giá"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

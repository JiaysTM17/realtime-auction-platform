import type { OrderRecord, PlaceBidResponse } from "@auction/contracts";
import { formatVnd } from "@auction/domain";
import { useEffect, useRef, useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";
import { useAuctionStream } from "../hooks/useAuctionStream";

interface Props {
  auctionId: string;
  currentUserId: string;
  onBack: () => void;
}

export function AuctionDetailPage({ auctionId, currentUserId, onBack }: Props) {
  const { snapshot, bids, streamStatus } = useAuctionStream(auctionId);
  const [amountInput, setAmountInput] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [myLatestBid, setMyLatestBid] = useState<PlaceBidResponse | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wonOrder, setWonOrder] = useState<OrderRecord | null>(null);

  const pendingKeyRef = useRef<string | null>(null);
  const bidBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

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
        <button type="button" onClick={onBack}>← Quay lại danh mục</button>
        <p role="status">Đang tải thông tin phiên đấu giá...</p>
      </main>
    );
  }

  const isLeading = myLatestBid !== null && snapshot.leadingBidId === myLatestBid.bidId;
  const canBid = snapshot.bidAvailability === "OPEN" && streamStatus === "connected" && !submitting;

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
        setErrorMessage(err.payload.message);
        if (err.payload.minimum) {
          setAmountInput(err.payload.minimum);
        }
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
      <button type="button" onClick={onBack}>← Quay lại danh mục</button>

      {/* Vùng 1: Đầu trang */}
      <header className="card">
        <h1>{snapshot.title}</h1>
        <p className="muted">Mã phiên: {snapshot.id} · Người bán: {snapshot.sellerAlias}</p>
        {snapshot.displayState === "cancelled" && (
          <div role="alert" className="banner-alert">
            Phiên đấu giá đã bị hủy: {snapshot.publicCancelReason}
          </div>
        )}
        <p>{snapshot.description}</p>
      </header>

      {/* Vùng 2: Giá & Thời gian */}
      <section className="card">
        <h2>
          {snapshot.currentPrice
            ? `Giá hiện tại: ${formatVnd(snapshot.currentPrice)}`
            : `Giá mở: ${formatVnd(snapshot.startPrice)}`}
        </h2>
        {snapshot.minimum && <p>Đặt từ {formatVnd(snapshot.minimum)} trở lên</p>}
        <p>
          Đóng lúc: {new Date(snapshot.endsAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} (Giờ VN)
        </p>
        <p className="muted">
          Trạng thái mạng: {streamStatus === "connected" ? "Đã kết nối trực tiếp" : "Đang đồng bộ lại dữ liệu..."}
        </p>
      </section>

      {/* Vùng 4: Phản hồi trạng thái (ARIA Live) */}
      <section aria-live="polite" role="status" className="card">
        {streamStatus === "syncing" && (
          <p role="alert">Đang đồng bộ lại dữ liệu... Thao tác đặt giá tạm khóa.</p>
        )}
        {snapshot.displayState === "closing" && <p>Đang chốt kết quả...</p>}
        {isLeading && snapshot.displayState === "live" && (
          <p><strong>Bạn đang dẫn đầu với mức {formatVnd(snapshot.currentPrice ?? "0")}</strong></p>
        )}
        {wonOrder && (
          <p><strong>Chúc mừng! Bạn đã thắng phiên này với giá {formatVnd(wonOrder.finalAmount)}</strong> (Mã đơn: {wonOrder.id})</p>
        )}
        {statusMessage && <p>{statusMessage}</p>}
        {errorMessage && <p role="alert">{errorMessage}</p>}
      </section>

      {/* Vùng 3: Thao tác Đặt giá */}
      <section className="card">
        <label htmlFor="bid-amount">Số tiền đặt (VND)</label>
        <input
          id="bid-amount"
          type="text"
          inputMode="numeric"
          value={amountInput}
          onChange={(e) => setAmountInput(e.target.value)}
          placeholder={snapshot.minimum ?? "Nhập số tiền"}
          disabled={!canBid}
        />
        <button
          ref={bidBtnRef}
          type="button"
          disabled={!canBid || !amountInput.trim()}
          onClick={() => setModalOpen(true)}
        >
          Đặt giá
        </button>
      </section>

      {/* Hộp xác nhận 2 bước (WCAG 2.2 AA Focus Restore) */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") closeModal();
          }}
        >
          <div className="modal-box">
            <h2 id="confirm-title">Xác nhận đặt giá</h2>
            <p>Món hàng: <strong>{snapshot.title}</strong></p>
            <p>Số tiền đặt: <strong>{formatVnd(amountInput.replace(/\D/g, "") || "0")}</strong></p>
            <p className="muted">Giờ đóng cố định. Lệnh đến sau giờ đóng sẽ bị từ chối.</p>
            <div className="modal-actions">
              <button type="button" onClick={closeModal} disabled={submitting}>Hủy</button>
              <button ref={confirmBtnRef} type="button" onClick={() => void handleConfirmBid()} disabled={submitting}>
                {submitting ? "Đang gửi..." : "Xác nhận đặt giá"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vùng 5: Lịch sử giá ẩn danh */}
      <section className="card">
        <h2>Lịch sử đặt giá</h2>
        {bids.length === 0 ? (
          <p>Chưa có lượt đặt giá nào.</p>
        ) : (
          <ul>
            {bids.map((b) => (
              <li key={b.bidId}>
                {b.bidderAlias} — {formatVnd(b.amount)} —{" "}
                {new Date(b.acceptedAt).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

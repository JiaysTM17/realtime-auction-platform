import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";
import { formatVnDateTime } from "../lib/format";

interface QueueItem {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  description: string;
  startPrice: string;
  increment: string;
  startsAt?: string | null;
  endsAt?: string | null;
  version: number;
}

export function ModerationPage({ currentUserId }: { currentUserId: string }) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [reason, setReason] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [cancelVersion, setCancelVersion] = useState("1");
  const [cancelInternalReason, setCancelInternalReason] = useState("");
  const [cancelPublicReason, setCancelPublicReason] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    void apiFetch<{ items: QueueItem[] }>("/v1/moderation/queue")
      .then((r) => setItems(r.items))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const act = async (id: string, action: "approve" | "return", version: number) => {
    setMsg(null);
    setErr(null);
    if (action === "return" && reason.trim().length < 5) {
      setErr("Vui lòng nhập lý do trả về tối thiểu 5 ký tự.");
      return;
    }
    setActingId(id);
    try {
      await apiFetch(`/v1/auctions/${id}/moderation`, {
        method: "POST",
        body: JSON.stringify({
          action,
          expectedVersion: version,
          ...(action === "return" ? { reason } : {}),
        }),
      });
      setMsg(action === "approve" ? "Đã duyệt phiên đấu giá." : "Đã trả về bản nháp kèm lý do.");
      setReason("");
      load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Lỗi kiểm duyệt.");
    } finally {
      setActingId(null);
    }
  };

  const handleCancelApproved = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    if (cancelInternalReason.trim().length < 5 || cancelPublicReason.trim().length < 5) {
      setErr("Lý do nội bộ và lý do công khai phải có tối thiểu 5 ký tự.");
      return;
    }
    setCancelling(true);
    try {
      await apiFetch(`/v1/auctions/${cancelId.trim()}/moderation`, {
        method: "POST",
        body: JSON.stringify({
          action: "cancel",
          expectedVersion: Number(cancelVersion),
          reason: cancelInternalReason,
          publicReason: cancelPublicReason,
        }),
      });
      setMsg(`Đã hủy phiên ${cancelId.trim()} và phát sự kiện CANCELLED tới phòng đấu giá.`);
      setCancelId("");
      setCancelInternalReason("");
      setCancelPublicReason("");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Không hủy được phiên.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <section>
      <div className="section-header">
        <div>
          <span className="brand-kicker" style={{ marginBottom: 4 }}>
            Curator Desk
          </span>
          <h2 style={{ marginBottom: 0 }}>Hàng chờ kiểm duyệt</h2>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="badge badge-scheduled">{items.length} phiên chờ duyệt</span>
          <button
            type="button"
            className="btn-ghost"
            disabled={loading}
            onClick={load}
            style={{ padding: "6px 12px", fontSize: "0.82rem" }}
          >
            {loading ? "Đang tải..." : "Làm mới"}
          </button>
        </div>
      </div>

      {msg && (
        <p role="status" className="alert-box alert-success">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="alert-error">
          {err}
        </p>
      )}

      <div className="card">
        <label htmlFor="mod-reason">Lý do trả về (bắt buộc khi từ chối duyệt)</label>
        <input
          id="mod-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Nhập lý do chi tiết để người bán chỉnh sửa..."
          style={{ marginBottom: 0 }}
        />
      </div>

      {loading ? (
        <div className="grid" role="status" aria-label="Đang tải hàng chờ kiểm duyệt">
          {[1, 2].map((n) => (
            <div key={n} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="skeleton-line" style={{ width: "36%" }} />
              <div className="skeleton-line" style={{ width: "75%", height: 22 }} />
              <div className="skeleton-line" style={{ width: "100%", height: 54 }} />
              <div className="skeleton-line" style={{ width: "85%" }} />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="card muted">Không có phiên nào đang chờ duyệt.</div>
      ) : (
        <div className="grid">
          {items.map((item) => {
            const isOwn = item.sellerId === currentUserId;
            return (
              <article key={item.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="auction-meta-row">
                  <span className="badge badge-scheduled">Chờ duyệt</span>
                  <span className="muted mono" style={{ fontSize: "0.78rem" }}>
                    v{item.version}
                  </span>
                </div>
                <h3 style={{ marginBottom: 0 }}>{item.title}</h3>
                <div className="auction-meta-row">
                  <p className="muted" style={{ margin: 0 }}>
                    Người bán: <strong>{item.sellerName}</strong> · <code className="mono">{item.id.slice(0, 8)}</code>
                  </p>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                    onClick={() => {
                      void navigator.clipboard?.writeText(item.id);
                      setCopiedId(item.id);
                      setTimeout(() => setCopiedId(null), 1800);
                    }}
                  >
                    {copiedId === item.id ? "Đã chép" : "Chép mã"}
                  </button>
                </div>
                <div className="price-block">
                  <span className="price-label">Giá mở · Bước giá</span>
                  <span className="price-value" style={{ fontSize: "1.05rem" }}>
                    {formatVnd(item.startPrice)} · +{formatVnd(item.increment)}
                  </span>
                </div>
                {item.startsAt && item.endsAt && (
                  <div className="muted" style={{ fontSize: "0.78rem", lineHeight: 1.5 }}>
                    <div>Mở: {formatVnDateTime(item.startsAt)}</div>
                    <div>Đóng: {formatVnDateTime(item.endsAt)}</div>
                    {Date.parse(item.startsAt) <= Date.now() && (
                      <div style={{ color: "var(--warn)", fontWeight: 600, marginTop: 4 }}>
                        Giờ mở phiên đã qua — nên trả về để người bán cập nhật lịch.
                      </div>
                    )}
                  </div>
                )}
                <p style={{ lineHeight: 1.55, margin: 0 }}>{item.description}</p>
                {isOwn ? (
                  <p role="alert" className="alert-error" style={{ marginTop: "auto" }}>
                    Không thể tự duyệt phiên của chính mình (P01).
                  </p>
                ) : (
                  <div className="modal-actions" style={{ marginTop: "auto" }}>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={actingId === item.id}
                      onClick={() => void act(item.id, "return", item.version)}
                    >
                      Trả về
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={actingId === item.id}
                      onClick={() => void act(item.id, "approve", item.version)}
                    >
                      {actingId === item.id ? "Đang xử lý..." : "Duyệt công bố"}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <form className="card" style={{ marginTop: 20 }} onSubmit={(e) => void handleCancelApproved(e)}>
        <h3>Hủy phiên đã duyệt khẩn cấp</h3>
        <div className="form-grid-2">
          <div>
            <label htmlFor="mod-cid">Mã phiên (auctionId UUID)</label>
            <input
              id="mod-cid"
              className="mono"
              value={cancelId}
              onChange={(e) => setCancelId(e.target.value)}
              placeholder="20000000-0000-0000-0000-..."
              required
            />
          </div>
          <div>
            <label htmlFor="mod-cver">Phiên bản hiện tại (expectedVersion)</label>
            <input
              id="mod-cver"
              className="mono"
              value={cancelVersion}
              onChange={(e) => setCancelVersion(e.target.value)}
              required
            />
          </div>
        </div>
        <div className="form-grid-2">
          <div>
            <label htmlFor="mod-cir">Lý do nội bộ (lưu Audit)</label>
            <input
              id="mod-cir"
              value={cancelInternalReason}
              onChange={(e) => setCancelInternalReason(e.target.value)}
              placeholder="Ghi nhận vi phạm hoặc yêu cầu thu hồi..."
              required
            />
          </div>
          <div>
            <label htmlFor="mod-cpr">Lý do công khai (hiển thị tới người đấu)</label>
            <input
              id="mod-cpr"
              value={cancelPublicReason}
              onChange={(e) => setCancelPublicReason(e.target.value)}
              placeholder="Thông báo công khai trên phòng đấu giá..."
              required
            />
          </div>
        </div>
        <button type="submit" className="btn-danger" disabled={cancelling}>
          {cancelling ? "Đang hủy..." : "Hủy phiên ngay"}
        </button>
      </form>
    </section>
  );
}

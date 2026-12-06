import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";

interface QueueItem {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  description: string;
  startPrice: string;
  increment: string;
  version: number;
}

export function ModerationPage({ currentUserId }: { currentUserId: string }) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    void apiFetch<{ items: QueueItem[] }>("/v1/moderation/queue")
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  };

  useEffect(() => {
    load();
  }, []);

  const act = async (id: string, action: "approve" | "return", version: number) => {
    setMsg(null);
    setErr(null);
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
        <span className="badge badge-scheduled">{items.length} phiên chờ duyệt</span>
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

      {items.length === 0 ? (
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
                <p className="muted" style={{ margin: 0 }}>
                  Người bán: <strong>{item.sellerName}</strong>
                </p>
                <div className="price-block">
                  <span className="price-label">Giá mở · Bước giá</span>
                  <span className="price-value" style={{ fontSize: "1.05rem" }}>
                    {formatVnd(item.startPrice)} · +{formatVnd(item.increment)}
                  </span>
                </div>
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
                      onClick={() => void act(item.id, "return", item.version)}
                    >
                      Trả về
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void act(item.id, "approve", item.version)}
                    >
                      Duyệt công bố
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

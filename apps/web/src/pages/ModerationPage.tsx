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
      <h2>Hàng chờ kiểm duyệt (S05)</h2>
      {msg && <p role="status">{msg}</p>}
      {err && <p role="alert">{err}</p>}
      <label htmlFor="mod-reason">Lý do trả về (nếu từ chối)</label>
      <input id="mod-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nhập lý do chi tiết..." />
      {items.length === 0 ? (
        <p className="card">Không có phiên nào đang chờ duyệt.</p>
      ) : (
        <div className="grid">
          {items.map((item) => {
            const isOwn = item.sellerId === currentUserId;
            return (
              <article key={item.id} className="card">
                <h3>{item.title}</h3>
                <p>Người bán: {item.sellerName}</p>
                <p>Giá mở: {formatVnd(item.startPrice)} · Bước: {formatVnd(item.increment)}</p>
                <p>{item.description}</p>
                {isOwn ? (
                  <p role="alert">Không thể tự duyệt phiên của chính mình (P01).</p>
                ) : (
                  <div className="modal-actions">
                    <button type="button" onClick={() => void act(item.id, "return", item.version)}>Trả về</button>
                    <button type="button" onClick={() => void act(item.id, "approve", item.version)}>Duyệt công bố</button>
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

import { useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";

interface AuditRow {
  id: string;
  actor_type: string;
  actor_id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
  correlation_id: string;
  created_at: string;
}

export function OperationsPage() {
  const [orderId, setOrderId] = useState("");
  const [expectedVersion, setExpectedVersion] = useState("1");
  const [reason, setReason] = useState("");
  const [entityId, setEntityId] = useState("");
  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleResolveOrder = async (action: "complete" | "cancel") => {
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ status: string; version: number }>(`/v1/orders/${orderId.trim()}/resolve`, {
        method: "POST",
        body: JSON.stringify({ action, reason, expectedVersion: Number(expectedVersion) }),
      });
      setMsg(`Đã cập nhật đơn sang ${res.status} (v${res.version}).`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Lỗi xử lý đơn.");
    }
  };

  const handleToggleFreeze = async (enabled: boolean) => {
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/v1/operations/flags/bidding_frozen`, {
        method: "POST",
        body: JSON.stringify({ enabled, reason: reason || "Thao tác vận hành khẩn cấp" }),
      });
      setMsg(enabled ? "ĐÃ BẬT cờ dừng nhận giá khẩn cấp." : "Đã tắt cờ dừng nhận giá.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Lỗi cập nhật cờ.");
    }
  };

  const handleSearchAudit = async () => {
    setErr(null);
    try {
      const q = entityId.trim() ? `?entityId=${encodeURIComponent(entityId.trim())}` : "";
      const res = await apiFetch<{ items: AuditRow[] }>(`/v1/operations/audit${q}`);
      setAudits(res.items);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Không tra cứu được nhật ký Audit.");
    }
  };

  return (
    <section>
      <div className="section-header">
        <div>
          <span className="brand-kicker" style={{ marginBottom: 4 }}>
            Operations & Audit Console
          </span>
          <h2 style={{ marginBottom: 0 }}>Bảng điều khiển Vận hành & Tra soát</h2>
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

      <div className="form-grid-2">
        <div className="card">
          <h3>Xử lý đơn mô phỏng</h3>
          <label htmlFor="op-oid">Mã đơn (orderId UUID)</label>
          <input
            id="op-oid"
            className="mono"
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            placeholder="00000000-0000-0000-0000-..."
          />
          <label htmlFor="op-ver">Phiên bản hiện tại (expectedVersion)</label>
          <input
            id="op-ver"
            className="mono"
            value={expectedVersion}
            onChange={(e) => setExpectedVersion(e.target.value)}
          />
          <label htmlFor="op-rsn">Lý do xử lý / khẩn cấp (tối thiểu 5 ký tự)</label>
          <input
            id="op-rsn"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ghi nhận đối soát hoặc lý do hủy..."
          />
          <div className="modal-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
            <button type="button" className="btn-primary" onClick={() => void handleResolveOrder("complete")}>
              Hoàn tất đơn
            </button>
            <button type="button" className="btn-ghost" onClick={() => void handleResolveOrder("cancel")}>
              Hủy đơn
            </button>
          </div>
        </div>

        <div className="card">
          <h3>Công tắc khẩn cấp hệ thống</h3>
          <p className="muted" style={{ lineHeight: 1.6 }}>
            Kích hoạt <code>bidding_frozen</code> để tạm khóa toàn bộ lệnh đặt giá mới trên sàn khi cần đối soát kỹ thuật.
          </p>
          <div className="modal-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap", marginTop: 18 }}>
            <button type="button" onClick={() => void handleToggleFreeze(true)}>
              Bật cờ dừng đặt giá
            </button>
            <button type="button" className="btn-ghost" onClick={() => void handleToggleFreeze(false)}>
              Mở lại đặt giá
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Tra soát nhật ký Audit</h3>
        <div className="filter-bar" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <label htmlFor="op-ent">Lọc theo entityId (tùy chọn UUID)</label>
            <input
              id="op-ent"
              className="mono"
              value={entityId}
              onChange={(e) => setEntityId(e.target.value)}
              placeholder="Để trống để xem 100 bản ghi gần nhất..."
              style={{ marginBottom: 0 }}
            />
          </div>
          <button type="button" className="btn-primary" onClick={() => void handleSearchAudit()}>
            Tra cứu nhật ký
          </button>
        </div>

        {audits.length > 0 && (
          <ul className="bid-feed" style={{ marginTop: 16 }}>
            {audits.map((a) => (
              <li key={a.id} style={{ flexWrap: "wrap", gap: 8 }}>
                <span>
                  <span className="badge badge-neutral" style={{ marginRight: 8 }}>
                    {a.action}
                  </span>
                  <code className="mono">{a.entity_type}:{a.entity_id}</code>
                </span>
                <span className="muted mono" style={{ fontSize: "0.78rem" }}>
                  corr={a.correlation_id.slice(0, 12)} · {a.reason ?? "—"}
                </span>
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  {new Date(a.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

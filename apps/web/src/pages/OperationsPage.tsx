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
      const res = await apiFetch<{ status: string; version: number }>(`/v1/orders/${orderId}/resolve`, {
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
    const q = entityId.trim() ? `?entityId=${encodeURIComponent(entityId.trim())}` : "";
    const res = await apiFetch<{ items: AuditRow[] }>(`/v1/operations/audit${q}`);
    setAudits(res.items);
  };

  return (
    <section>
      <h2>Bảng điều khiển Vận hành & Tra soát (S07)</h2>
      {msg && <p role="status">{msg}</p>}
      {err && <p role="alert">{err}</p>}

      <div className="card">
        <h3>Xử lý đơn mô phỏng (expectedVersion)</h3>
        <label htmlFor="op-oid">Mã đơn (orderId)</label>
        <input id="op-oid" value={orderId} onChange={(e) => setOrderId(e.target.value)} />
        <label htmlFor="op-ver">Phiên bản hiện tại (expectedVersion)</label>
        <input id="op-ver" value={expectedVersion} onChange={(e) => setExpectedVersion(e.target.value)} />
        <label htmlFor="op-rsn">Lý do xử lý / khẩn cấp</label>
        <input id="op-rsn" value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="modal-actions">
          <button type="button" onClick={() => void handleResolveOrder("complete")}>Hoàn tất đơn</button>
          <button type="button" onClick={() => void handleResolveOrder("cancel")}>Hủy đơn</button>
          <button type="button" onClick={() => void handleToggleFreeze(true)}>Bật cờ dừng đặt giá</button>
          <button type="button" onClick={() => void handleToggleFreeze(false)}>Mở lại đặt giá</button>
        </div>
      </div>

      <div className="card">
        <h3>Tra soát nhật ký Audit</h3>
        <label htmlFor="op-ent">Lọc theo entityId (tùy chọn)</label>
        <input id="op-ent" value={entityId} onChange={(e) => setEntityId(e.target.value)} />
        <button type="button" onClick={() => void handleSearchAudit()}>Tra cứu nhật ký</button>
        <ul>
          {audits.map((a) => (
            <li key={a.id}>
              [{a.created_at}] {a.action} · {a.entity_type}:{a.entity_id} · corr={a.correlation_id} · {a.reason ?? ""}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

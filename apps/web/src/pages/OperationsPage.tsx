import type { OrderRecord } from "@auction/contracts";
import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";
import { getOrderBadgeMeta, StatusBadge } from "../components/StatusBadge";
import { formatVnDateTime } from "../lib/format";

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
  const [auditSearched, setAuditSearched] = useState(false);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [inviteLoginId, setInviteLoginId] = useState("");
  const [inviteDisplayName, setInviteDisplayName] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "moderator" | "operations" | "admin">("member");
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [lockAccountId, setLockAccountId] = useState("");
  const [lockReason, setLockReason] = useState("");
  const [biddingFrozen, setBiddingFrozen] = useState<boolean | null>(null);
  const [recentOrders, setRecentOrders] = useState<OrderRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [busyAction, setBusyAction] = useState<"resolve" | "freeze" | "invite" | "lock" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadConsoleState = () => {
    setLoadingOrders(true);
    void apiFetch<{ enabled: boolean }>("/v1/operations/flags/bidding_frozen")
      .then((f) => setBiddingFrozen(f.enabled))
      .catch(() => setBiddingFrozen(null));
    void apiFetch<{ items: OrderRecord[] }>("/v1/operations/orders")
      .then((r) => setRecentOrders(r.items))
      .catch(() => setRecentOrders([]))
      .finally(() => setLoadingOrders(false));
  };

  useEffect(() => {
    loadConsoleState();
  }, []);

  const handleResolveOrder = async (action: "complete" | "cancel") => {
    setMsg(null);
    setErr(null);
    if (!orderId.trim()) {
      setErr("Vui lòng nhập mã đơn hàng (orderId).");
      return;
    }
    if (reason.trim().length < 5) {
      setErr("Vui lòng nhập lý do xử lý tối thiểu 5 ký tự.");
      return;
    }
    setBusyAction("resolve");
    try {
      const res = await apiFetch<{ status: string; version: number }>(`/v1/orders/${orderId.trim()}/resolve`, {
        method: "POST",
        body: JSON.stringify({ action, reason, expectedVersion: Number(expectedVersion) }),
      });
      setMsg(`Đã cập nhật đơn sang ${res.status} (v${res.version}).`);
      setExpectedVersion(String(res.version));
      loadConsoleState();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Lỗi xử lý đơn.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleFreeze = async (enabled: boolean) => {
    setMsg(null);
    setErr(null);
    setBusyAction("freeze");
    try {
      await apiFetch(`/v1/operations/flags/bidding_frozen`, {
        method: "POST",
        body: JSON.stringify({ enabled, reason: reason || "Thao tác vận hành khẩn cấp" }),
      });
      setMsg(enabled ? "ĐÃ BẬT cờ dừng nhận giá khẩn cấp." : "Đã tắt cờ dừng nhận giá.");
      setBiddingFrozen(enabled);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Lỗi cập nhật cờ.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSearchAudit = async () => {
    setErr(null);
    setLoadingAudit(true);
    try {
      const q = entityId.trim() ? `?entityId=${encodeURIComponent(entityId.trim())}` : "";
      const res = await apiFetch<{ items: AuditRow[] }>(`/v1/operations/audit${q}`);
      setAudits(res.items);
      setAuditSearched(true);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Không tra cứu được nhật ký Audit.");
    } finally {
      setLoadingAudit(false);
    }
  };

  const handleInviteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    setIssuedToken(null);
    setBusyAction("invite");
    try {
      const res = await apiFetch<{ accountId: string; inviteToken: string }>("/v1/operations/accounts", {
        method: "POST",
        body: JSON.stringify({
          loginId: inviteLoginId.trim(),
          displayName: inviteDisplayName.trim(),
          role: inviteRole,
        }),
      });
      setIssuedToken(res.inviteToken);
      setMsg(`Đã tạo lời mời cho ${inviteLoginId.trim()} (ID: ${res.accountId}).`);
      setInviteLoginId("");
      setInviteDisplayName("");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Không tạo được lời mời tài khoản.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleLockAccount = async () => {
    setMsg(null);
    setErr(null);
    if (!lockAccountId.trim()) {
      setErr("Vui lòng nhập mã tài khoản (accountId).");
      return;
    }
    if (lockReason.trim().length < 5) {
      setErr("Vui lòng nhập lý do khóa tối thiểu 5 ký tự.");
      return;
    }
    setBusyAction("lock");
    try {
      await apiFetch(`/v1/operations/accounts/${lockAccountId.trim()}/lock`, {
        method: "POST",
        body: JSON.stringify({ reason: lockReason }),
      });
      setMsg(`Đã khóa tài khoản ${lockAccountId.trim()} và thu hồi toàn bộ phiên đăng nhập.`);
      setLockAccountId("");
      setLockReason("");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.payload.message : "Không khóa được tài khoản.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section>
      <div className="section-header">
        <div>
          <span className="brand-kicker" style={{ marginBottom: 4 }}>
            Operations & Audit Console
          </span>
          <h2 style={{ marginBottom: 0 }}>Bảng điều khiển Vận hành &amp; Tra soát</h2>
        </div>
      </div>

      {biddingFrozen !== null && (
        <div className={`ops-status-banner ${biddingFrozen ? "frozen" : "normal"}`} role="status">
          <div>
            <strong>
              {biddingFrozen
                ? "CẢNH BÁO: Hệ thống đang KHÓA nhận giá khẩn cấp (bidding_frozen = true)"
                : "Trạng thái sàn: Đang mở nhận giá bình thường"}
            </strong>
            <div style={{ fontSize: "0.82rem", opacity: 0.85, marginTop: 2 }}>
              Theo dõi thời gian thực cờ khẩn cấp và hàng đợi đơn sau đấu giá.
            </div>
          </div>
          <div className="mono" style={{ fontSize: "0.85rem", fontWeight: 700 }}>
            Đơn chờ xử lý: {recentOrders.filter((o) => o.status === "new").length} / {recentOrders.length}
          </div>
        </div>
      )}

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
            <button type="button" className="btn-primary" disabled={busyAction === "resolve"} onClick={() => void handleResolveOrder("complete")}>
              {busyAction === "resolve" ? "Đang xử lý..." : "Hoàn tất đơn"}
            </button>
            <button type="button" className="btn-ghost" disabled={busyAction === "resolve"} onClick={() => void handleResolveOrder("cancel")}>
              Hủy đơn
            </button>
          </div>
        </div>

        <div className="card">
          <div className="auction-meta-row" style={{ marginBottom: 10 }}>
            <h3 style={{ marginBottom: 0 }}>Công tắc khẩn cấp hệ thống</h3>
            {biddingFrozen !== null && (
              <span className={biddingFrozen ? "badge badge-cancelled" : "badge badge-live"}>
                {biddingFrozen ? "Đang khóa đặt giá" : "Hoạt động bình thường"}
              </span>
            )}
          </div>
          <p className="muted" style={{ lineHeight: 1.6 }}>
            Kích hoạt <code>bidding_frozen</code> để tạm khóa toàn bộ lệnh đặt giá mới trên sàn khi cần đối soát kỹ thuật.
          </p>
          <div className="modal-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap", marginTop: 18 }}>
            <button type="button" className="btn-danger" disabled={busyAction === "freeze"} onClick={() => void handleToggleFreeze(true)}>
              Bật cờ dừng đặt giá
            </button>
            <button type="button" className="btn-ghost" disabled={busyAction === "freeze"} onClick={() => void handleToggleFreeze(false)}>
              Mở lại đặt giá
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="section-header" style={{ marginBottom: 12 }}>
          <h3 style={{ marginBottom: 0 }}>Danh sách đơn hàng gần đây</h3>
          <button
            type="button"
            className="btn-ghost"
            disabled={loadingOrders}
            onClick={loadConsoleState}
            style={{ padding: "6px 12px", fontSize: "0.82rem" }}
          >
            {loadingOrders ? "Đang tải..." : "Làm mới"}
          </button>
        </div>
        {loadingOrders ? (
          <div className="skeleton-line" style={{ width: "100%", height: 42 }} />
        ) : recentOrders.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Chưa có đơn hàng nào được tạo từ phiên đấu giá.
          </p>
        ) : (
          <ul className="bid-feed">
            {recentOrders.slice(0, 10).map((o) => (
              <li key={o.id} style={{ flexWrap: "wrap", gap: 8 }}>
                <span>
                  <StatusBadge meta={getOrderBadgeMeta(o.status)} />{" "}
                  <code className="mono" style={{ marginLeft: 6 }}>
                    #{o.id.slice(0, 8)}
                  </code>{" "}
                  · <strong className="mono">{formatVnd(o.finalAmount)}</strong>
                </span>
                <span className="muted mono" style={{ fontSize: "0.78rem" }}>
                  v{o.version} · {formatVnDateTime(o.createdAt)}
                </span>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                  onClick={() => {
                    setOrderId(o.id);
                    setExpectedVersion(String(o.version));
                  }}
                >
                  Chọn xử lý
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="form-grid-2">
        <form className="card" onSubmit={(e) => void handleInviteAccount(e)}>
          <h3>Mời thành viên mới (Admin)</h3>
          <label htmlFor="op-inv-login">Mã định danh (loginId)</label>
          <input
            id="op-inv-login"
            value={inviteLoginId}
            onChange={(e) => setInviteLoginId(e.target.value)}
            placeholder="vd: collector@pilot.local"
            required
          />
          <label htmlFor="op-inv-name">Tên hiển thị</label>
          <input
            id="op-inv-name"
            value={inviteDisplayName}
            onChange={(e) => setInviteDisplayName(e.target.value)}
            placeholder="Nguyễn Văn A"
            required
          />
          <label htmlFor="op-inv-role">Vai trò</label>
          <select
            id="op-inv-role"
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as "member" | "moderator" | "operations" | "admin")}
          >
            <option value="member">member</option>
            <option value="moderator">moderator</option>
            <option value="operations">operations</option>
            <option value="admin">admin</option>
          </select>
          <button type="submit" className="btn-primary" disabled={busyAction === "invite"}>
            {busyAction === "invite" ? "Đang tạo..." : "Tạo mã mời (72h)"}
          </button>
          {issuedToken && (
            <div
              className="alert-box alert-success"
              style={{ marginTop: 12, wordBreak: "break-all", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}
            >
              <span>
                Mã kích hoạt: <code className="mono">{issuedToken}</code>
              </span>
              <button
                type="button"
                className="btn-ghost"
                style={{ padding: "4px 10px", fontSize: "0.78rem", flexShrink: 0 }}
                onClick={() => {
                  void navigator.clipboard?.writeText(issuedToken);
                  setCopiedToken(true);
                  setTimeout(() => setCopiedToken(false), 1800);
                }}
              >
                {copiedToken ? "Đã chép" : "Sao chép"}
              </button>
            </div>
          )}
        </form>

        <div className="card">
          <h3>Khóa tài khoản khẩn cấp (Admin)</h3>
          <label htmlFor="op-lock-id">Mã tài khoản (accountId UUID)</label>
          <input
            id="op-lock-id"
            className="mono"
            value={lockAccountId}
            onChange={(e) => setLockAccountId(e.target.value)}
            placeholder="10000000-0000-0000-0000-..."
          />
          <label htmlFor="op-lock-rsn">Lý do khóa (tối thiểu 5 ký tự)</label>
          <input
            id="op-lock-rsn"
            value={lockReason}
            onChange={(e) => setLockReason(e.target.value)}
            placeholder="Vi phạm quy chế hoặc yêu cầu bảo mật..."
          />
          <button type="button" className="btn-danger" disabled={busyAction === "lock"} onClick={() => void handleLockAccount()}>
            {busyAction === "lock" ? "Đang khóa..." : "Khóa tài khoản & Thu hồi phiên"}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="section-header" style={{ marginBottom: 12 }}>
          <h3 style={{ marginBottom: 0 }}>Tra soát nhật ký Audit</h3>
          {audits.length > 0 && (
            <span className="muted mono" style={{ fontSize: "0.82rem" }}>
              {audits.length} bản ghi
            </span>
          )}
        </div>
        <div className="filter-bar" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <label htmlFor="op-ent">Lọc theo entityId (tùy chọn UUID)</label>
            <input
              id="op-ent"
              className="mono"
              value={entityId}
              onChange={(e) => setEntityId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !loadingAudit) {
                  void handleSearchAudit();
                }
              }}
              placeholder="Để trống để xem 100 bản ghi gần nhất..."
              style={{ marginBottom: 0 }}
            />
          </div>
          <button type="button" className="btn-primary" disabled={loadingAudit} onClick={() => void handleSearchAudit()}>
            {loadingAudit ? "Đang tra cứu..." : "Tra cứu nhật ký"}
          </button>
        </div>

        {auditSearched && !loadingAudit && audits.length === 0 && (
          <p className="muted" style={{ marginTop: 14, marginBottom: 0 }}>
            Không tìm thấy bản ghi Audit nào khớp.
          </p>
        )}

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
                  {formatVnDateTime(a.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

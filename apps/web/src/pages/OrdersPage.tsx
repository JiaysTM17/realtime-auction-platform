import type { OrderRecord } from "@auction/contracts";
import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";
import { getOrderBadgeMeta, StatusBadge } from "../components/StatusBadge";
import { formatVnDateTime } from "../lib/format";

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    void apiFetch<{ items: OrderRecord[] }>("/v1/me/orders")
      .then((r) => setOrders(r.items))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <section>
      <div className="section-header">
        <div>
          <span className="brand-kicker" style={{ marginBottom: 4 }}>
            Post-Auction Settlement
          </span>
          <h2 style={{ marginBottom: 0 }}>Đơn mô phỏng của tôi</h2>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="muted">{orders.length} đơn hàng</span>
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

      {loading ? (
        <div className="grid" role="status" aria-label="Đang tải danh sách đơn hàng">
          {[1, 2].map((n) => (
            <div key={n} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="skeleton-line" style={{ width: "38%" }} />
              <div className="skeleton-line" style={{ width: "60%", height: 22 }} />
              <div className="skeleton-line" style={{ width: "100%", height: 54 }} />
              <div className="skeleton-line" style={{ width: "80%" }} />
            </div>
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="card muted">Bạn chưa có đơn hàng nào từ các phiên đấu giá đã chốt.</div>
      ) : (
        <>
          <div className="kpi-strip" aria-label="Tổng quan đơn thắng đấu giá">
            <div className="kpi-card kpi-card-dark">
              <span className="price-label" style={{ color: "rgba(244,239,230,0.68)" }}>
                Tổng giá trị giao dịch
              </span>
              <span className="kpi-value mono" style={{ color: "var(--gold-bright)" }}>
                {formatVnd(
                  orders
                    .filter((o) => o.status !== "cancelled")
                    .reduce((sum, o) => sum + BigInt(o.finalAmount), 0n),
                )}
              </span>
            </div>
            <div className="kpi-card">
              <span className="price-label">Tổng số đơn</span>
              <span className="kpi-value mono">{orders.length}</span>
            </div>
            <div className="kpi-card">
              <span className="price-label">Chờ xử lý</span>
              <span className="kpi-value mono" style={{ color: "var(--gold-hover)" }}>
                {orders.filter((o) => o.status === "new").length}
              </span>
            </div>
            <div className="kpi-card">
              <span className="price-label">Hoàn tất</span>
              <span className="kpi-value mono" style={{ color: "var(--live)" }}>
                {orders.filter((o) => o.status === "completed").length}
              </span>
            </div>
          </div>

          <div className="nav-pills" style={{ marginBottom: 16 }}>
            {[
              { value: "", label: "Tất cả", count: orders.length },
              { value: "new", label: "Chờ xử lý", count: orders.filter((o) => o.status === "new").length },
              { value: "completed", label: "Hoàn tất", count: orders.filter((o) => o.status === "completed").length },
              { value: "cancelled", label: "Đã hủy", count: orders.filter((o) => o.status === "cancelled").length },
            ].map((chip) => (
              <button
                key={chip.value || "all"}
                type="button"
                aria-pressed={statusFilter === chip.value}
                className={statusFilter === chip.value ? "btn-active" : "btn-ghost"}
                style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                onClick={() => setStatusFilter(chip.value)}
              >
                {chip.label} ({chip.count})
              </button>
            ))}
          </div>
          {(() => {
            const visibleOrders = orders.filter((o) => !statusFilter || o.status === statusFilter);
            if (visibleOrders.length === 0) {
              return (
                <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <span className="muted">Không có đơn hàng nào khớp bộ lọc trạng thái.</span>
                  <button type="button" className="btn-ghost" onClick={() => setStatusFilter("")}>
                    Xem tất cả
                  </button>
                </div>
              );
            }
            return (
              <div className="grid">
                {visibleOrders.map((o) => (
                  <article key={o.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div className="auction-meta-row">
                      <StatusBadge meta={getOrderBadgeMeta(o.status)} />
                      <span className="muted mono" style={{ fontSize: "0.78rem" }}>
                        v{o.version}
                      </span>
                    </div>
                    <h3 style={{ marginBottom: 0 }}>Đơn #{o.id.slice(0, 8)}</h3>
                    <div className="price-block">
                      <span className="price-label">Giá chốt giao dịch</span>
                      <span className="price-value">{formatVnd(o.finalAmount)}</span>
                    </div>
                    <div className="muted" style={{ fontSize: "0.82rem", lineHeight: 1.6 }}>
                      <div>
                        Mã hỗ trợ: <code className="mono">{o.id}</code>
                      </div>
                      <div>
                        Mã phiên: <code className="mono">{o.auctionId}</code>
                      </div>
                      <div>Tạo lúc: {formatVnDateTime(o.createdAt)}</div>
                    </div>
                    {o.resolveReason && (
                      <p className="alert-box alert-success" style={{ margin: 0 }}>
                        Ghi chú xử lý: {o.resolveReason}
                      </p>
                    )}
                    <div style={{ display: "flex", gap: 8, marginTop: "auto", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => {
                          window.location.hash = `auction=${o.auctionId}`;
                        }}
                      >
                        Xem phòng đấu giá
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ flex: 1 }}
                        onClick={() => {
                          void navigator.clipboard?.writeText(o.id);
                          setCopiedOrderId(o.id);
                          setTimeout(() => setCopiedOrderId(null), 1800);
                        }}
                      >
                        {copiedOrderId === o.id ? "Đã sao chép mã" : "Sao chép mã đơn"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            );
          })()}
        </>
      )}
    </section>
  );
}

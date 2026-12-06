import type { OrderRecord } from "@auction/contracts";
import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

function orderStatusBadge(status: OrderRecord["status"]) {
  switch (status) {
    case "completed":
      return <span className="badge badge-live">Hoàn tất</span>;
    case "cancelled":
      return <span className="badge badge-cancelled">Đã hủy</span>;
    default:
      return <span className="badge badge-scheduled">Chờ xử lý</span>;
  }
}

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void apiFetch<{ items: OrderRecord[] }>("/v1/me/orders")
      .then((r) => setOrders(r.items))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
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
        <span className="muted">{orders.length} đơn hàng</span>
      </div>

      {loading ? (
        <div className="card muted" role="status">
          Đang tải danh sách đơn hàng...
        </div>
      ) : orders.length === 0 ? (
        <div className="card muted">Bạn chưa có đơn hàng nào từ các phiên đấu giá đã chốt.</div>
      ) : (
        <div className="grid">
          {orders.map((o) => (
            <article key={o.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="auction-meta-row">
                {orderStatusBadge(o.status)}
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
                <div>
                  Tạo lúc: {new Date(o.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                </div>
              </div>
              {o.resolveReason && (
                <p className="alert-box alert-success" style={{ margin: 0 }}>
                  Ghi chú xử lý: {o.resolveReason}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

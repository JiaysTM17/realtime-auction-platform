import type { OrderRecord } from "@auction/contracts";
import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

export function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);

  useEffect(() => {
    void apiFetch<{ items: OrderRecord[] }>("/v1/me/orders")
      .then((r) => setOrders(r.items))
      .catch(() => setOrders([]));
  }, []);

  return (
    <section>
      <h2>Đơn mô phỏng của tôi (S06)</h2>
      {orders.length === 0 ? (
        <p className="card">Bạn chưa có đơn hàng nào.</p>
      ) : (
        <div className="grid">
          {orders.map((o) => (
            <article key={o.id} className="card">
              <h3>Đơn #{o.id.slice(0, 8)}</h3>
              <p>Mã hỗ trợ: <code>{o.id}</code></p>
              <p>Mã phiên: <code>{o.auctionId}</code></p>
              <p>Giá chốt: <strong>{formatVnd(o.finalAmount)}</strong></p>
              <p>Trạng thái: <strong>{o.status}</strong> (v{o.version})</p>
              {o.resolveReason && <p>Ghi chú xử lý: {o.resolveReason}</p>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

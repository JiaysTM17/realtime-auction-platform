import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";

interface MyAuction {
  id: string;
  title: string | null;
  state: string;
  startPrice: string | null;
  increment: string | null;
  version: number;
  returnReason: string | null;
}

export function SellerAuctionsPage() {
  const [items, setItems] = useState<MyAuction[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startPrice, setStartPrice] = useState("100000");
  const [increment, setIncrement] = useState("10000");
  const [imageIds, setImageIds] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    void apiFetch<{ items: MyAuction[] }>("/v1/me/auctions")
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  };

  useEffect(() => {
    load();
  }, []);

  const handleUploadImage = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiFetch<{ imageId: string }>("/v1/images", { method: "POST", body: fd });
      setImageIds((prev) => [...prev, res.imageId]);
      setMessage("Đã tải ảnh và xóa metadata EXIF thành công.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.payload.message : "Lỗi tải ảnh.");
    }
  };

  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const startsAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const endsAt = new Date(Date.now() + 70 * 60_000).toISOString();
    try {
      const res = await apiFetch<{ id: string }>("/v1/auctions", {
        method: "POST",
        body: JSON.stringify({ title, description, startPrice, increment, startsAt, endsAt, imageIds }),
      });
      setMessage(`Đã tạo bản nháp (${res.id}).`);
      setTitle("");
      setDescription("");
      setImageIds([]);
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.payload.message : "Không tạo được bản nháp.");
    }
  };

  const handleAction = async (id: string, action: "submit" | "withdraw", version: number) => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/v1/auctions/${id}/${action}`, {
        method: "POST",
        body: JSON.stringify({ expectedVersion: version }),
      });
      setMessage(action === "submit" ? "Đã gửi phiên vào hàng chờ kiểm duyệt." : "Đã rút phiên về bản nháp.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.payload.message : "Thao tác thất bại.");
    }
  };

  return (
    <section>
      <h2>Quản lý tin của tôi (S04)</h2>
      <form className="card" onSubmit={(e) => void handleCreateDraft(e)}>
        <h3>Tạo bản nháp phiên mới</h3>
        <label htmlFor="s-title">Tiêu đề (5–120 ký tự)</label>
        <input id="s-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="s-desc">Mô tả (20–5000 ký tự)</label>
        <input id="s-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
        <label htmlFor="s-price">Giá mở (VND)</label>
        <input id="s-price" value={startPrice} onChange={(e) => setStartPrice(e.target.value)} />
        <label htmlFor="s-inc">Bước giá tối thiểu (VND)</label>
        <input id="s-inc" value={increment} onChange={(e) => setIncrement(e.target.value)} />
        <label htmlFor="s-img">Ảnh sản phẩm (JPEG/PNG ≤ 5 MB)</label>
        <input id="s-img" type="file" accept="image/jpeg,image/png" onChange={(e) => void handleUploadImage(e.target.files?.[0])} />
        <p className="muted">Số ảnh đã gắn: {imageIds.length}</p>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit">Lưu bản nháp</button>
      </form>

      <div className="grid">
        {items.map((a) => (
          <article key={a.id} className="card">
            <h3>{a.title ?? "(Chưa có tiêu đề)"}</h3>
            <p>Trạng thái: <strong>{a.state}</strong> (v{a.version})</p>
            {a.startPrice && <p>Giá mở: {formatVnd(a.startPrice)}</p>}
            {a.returnReason && <p role="alert">Lý do bị trả về: {a.returnReason}</p>}
            {a.state === "draft" && (
              <button type="button" onClick={() => void handleAction(a.id, "submit", a.version)}>Gửi duyệt</button>
            )}
            {a.state === "review" && (
              <button type="button" onClick={() => void handleAction(a.id, "withdraw", a.version)}>Rút về nháp</button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

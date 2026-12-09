import { formatVnd } from "@auction/domain";
import { useEffect, useState } from "react";
import { ApiClientError, apiFetch } from "../api/client";
import { getAuctionBadgeMeta, StatusBadge } from "../components/StatusBadge";
import { formatVnDateTime } from "../lib/format";

interface MyAuction {
  id: string;
  title: string | null;
  description: string | null;
  state: string;
  startPrice: string | null;
  increment: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  version: number;
  returnReason: string | null;
}

function toLocalInputValue(offsetMinutes: number): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function SellerAuctionsPage() {
  const [items, setItems] = useState<MyAuction[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startPrice, setStartPrice] = useState("100000");
  const [increment, setIncrement] = useState("10000");
  const [startsAtLocal, setStartsAtLocal] = useState(() => toLocalInputValue(10));
  const [endsAtLocal, setEndsAtLocal] = useState(() => toLocalInputValue(70));
  const [imageIds, setImageIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editStartPrice, setEditStartPrice] = useState("");
  const [editIncrement, setEditIncrement] = useState("");
  const [editVersion, setEditVersion] = useState(1);
  const [stateFilter, setStateFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    void apiFetch<{ items: MyAuction[] }>("/v1/me/auctions")
      .then((r) => setItems(r.items))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleUploadImage = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    if (!["image/jpeg", "image/png"].includes(file.type)) {
      setError("Chỉ hỗ trợ ảnh định dạng JPEG hoặc PNG.");
      input.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Kích thước ảnh tối đa 5 MB.");
      input.value = "";
      return;
    }
    const fd = new FormData();
    fd.append("file", file);
    setUploadingImage(true);
    try {
      const res = await apiFetch<{ imageId: string }>("/v1/images", { method: "POST", body: fd });
      setImageIds((prev) => [...prev, res.imageId]);
      setMessage("Đã tải ảnh và xóa metadata EXIF thành công.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.payload.message : "Lỗi tải ảnh.");
    } finally {
      setUploadingImage(false);
      input.value = "";
    }
  };

  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (title.trim().length < 5) {
      setError("Tiêu đề phải có ít nhất 5 ký tự.");
      return;
    }
    if (description.trim().length < 20) {
      setError("Mô tả chi tiết phải có ít nhất 20 ký tự.");
      return;
    }
    if (!/^\d+$/.test(startPrice.trim()) || BigInt(startPrice.trim()) <= 0n || !/^\d+$/.test(increment.trim()) || BigInt(increment.trim()) <= 0n) {
      setError("Giá mở và bước giá phải là số nguyên dương.");
      return;
    }
    const startsAtDate = new Date(startsAtLocal);
    const endsAtDate = new Date(endsAtLocal);
    if (Number.isNaN(startsAtDate.getTime()) || Number.isNaN(endsAtDate.getTime())) {
      setError("Vui lòng chọn thời gian mở và đóng phiên hợp lệ.");
      return;
    }
    if (endsAtDate.getTime() <= startsAtDate.getTime()) {
      setError("Thời gian đóng phiên phải sau thời gian mở phiên.");
      return;
    }
    const startsAt = startsAtDate.toISOString();
    const endsAt = endsAtDate.toISOString();
    setSubmittingDraft(true);
    try {
      const res = await apiFetch<{ id: string }>("/v1/auctions", {
        method: "POST",
        body: JSON.stringify({ title, description, startPrice, increment, startsAt, endsAt, imageIds }),
      });
      setMessage(`Đã tạo bản nháp (${res.id}).`);
      setTitle("");
      setDescription("");
      setImageIds([]);
      setStartsAtLocal(toLocalInputValue(10));
      setEndsAtLocal(toLocalInputValue(70));
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.payload.message : "Không tạo được bản nháp.");
    } finally {
      setSubmittingDraft(false);
    }
  };

  const handleAction = async (id: string, action: "submit" | "withdraw", version: number) => {
    setError(null);
    setMessage(null);
    setBusyId(id);
    try {
      await apiFetch(`/v1/auctions/${id}/${action}`, {
        method: "POST",
        body: JSON.stringify({ expectedVersion: version }),
      });
      setMessage(action === "submit" ? "Đã gửi phiên vào hàng chờ kiểm duyệt." : "Đã rút phiên về bản nháp.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.payload.message : "Thao tác thất bại.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEdit = async (id: string) => {
    setError(null);
    setMessage(null);
    if (editTitle.trim().length < 5) {
      setError("Tiêu đề phải có ít nhất 5 ký tự.");
      return;
    }
    if (editDescription.trim().length < 20) {
      setError("Mô tả phải có ít nhất 20 ký tự.");
      return;
    }
    if (!/^\d+$/.test(editStartPrice.trim()) || BigInt(editStartPrice.trim()) <= 0n || !/^\d+$/.test(editIncrement.trim()) || BigInt(editIncrement.trim()) <= 0n) {
      setError("Giá mở và bước giá phải là số nguyên dương.");
      return;
    }
    setBusyId(id);
    try {
      await apiFetch(`/v1/auctions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          expectedVersion: editVersion,
          title: editTitle,
          description: editDescription,
          startPrice: editStartPrice,
          increment: editIncrement,
        }),
      });
      setEditingId(null);
      setMessage("Đã cập nhật bản nháp thành công.");
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.payload.message : "Không cập nhật được bản nháp.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <div className="section-header">
        <div>
          <span className="brand-kicker" style={{ marginBottom: 4 }}>
            Seller Studio
          </span>
          <h2 style={{ marginBottom: 0 }}>Quản lý tin của tôi</h2>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="muted">{items.length} phiên đã tạo</span>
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

      <div className="kpi-strip" aria-label="Tổng quan lô ký gửi">
        <div className="kpi-card">
          <span className="price-label">Tổng số lô</span>
          <span className="kpi-value mono">{items.length}</span>
        </div>
        <div className="kpi-card">
          <span className="price-label">Đang mở / Đã duyệt</span>
          <span className="kpi-value mono" style={{ color: "var(--live)" }}>
            {items.filter((i) => i.state === "approved").length}
          </span>
        </div>
        <div className="kpi-card">
          <span className="price-label">Chờ kiểm duyệt</span>
          <span className="kpi-value mono" style={{ color: "var(--gold-hover)" }}>
            {items.filter((i) => i.state === "review").length}
          </span>
        </div>
        <div className="kpi-card">
          <span className="price-label">Bản nháp</span>
          <span className="kpi-value mono">{items.filter((i) => i.state === "draft").length}</span>
        </div>
      </div>

      <form className="card" onSubmit={(e) => void handleCreateDraft(e)}>
        <h3 style={{ marginBottom: 14 }}>Tạo bản nháp phiên mới</h3>

        <label htmlFor="s-title">
          Tiêu đề (5–120 ký tự) · <span className="muted mono">{title.trim().length}/120</span>
        </label>
        <input
          id="s-title"
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ví dụ: Đồng hồ cơ cổ Thụy Sĩ 1968..."
        />

        <label htmlFor="s-desc">
          Mô tả chi tiết (20–5000 ký tự) · <span className="muted mono">{description.trim().length}/5000</span>
        </label>
        <textarea
          id="s-desc"
          rows={3}
          maxLength={5000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Mô tả tình trạng, xuất xứ, phụ kiện đi kèm..."
        />

        <div className="form-grid-2">
          <div>
            <label htmlFor="s-price">
              Giá mở (VND) ·{" "}
              <span className="muted mono">
                {/^\d+$/.test(startPrice.trim()) && Number(startPrice.trim()) > 0
                  ? formatVnd(startPrice.trim())
                  : "—"}
              </span>
            </label>
            <input
              id="s-price"
              className="mono"
              value={startPrice}
              onChange={(e) => setStartPrice(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="s-inc">
              Bước giá tối thiểu (VND) ·{" "}
              <span className="muted mono">
                {/^\d+$/.test(increment.trim()) && Number(increment.trim()) > 0
                  ? formatVnd(increment.trim())
                  : "—"}
              </span>
            </label>
            <input
              id="s-inc"
              className="mono"
              value={increment}
              onChange={(e) => setIncrement(e.target.value)}
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div>
            <label htmlFor="s-start">Thời điểm mở phiên</label>
            <input
              id="s-start"
              type="datetime-local"
              value={startsAtLocal}
              onChange={(e) => setStartsAtLocal(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="s-end">Thời điểm đóng phiên</label>
            <input
              id="s-end"
              type="datetime-local"
              value={endsAtLocal}
              onChange={(e) => setEndsAtLocal(e.target.value)}
            />
          </div>
        </div>

        <label htmlFor="s-img">Ảnh sản phẩm (JPEG/PNG ≤ 5 MB, tự động xóa EXIF)</label>
        <input
          id="s-img"
          type="file"
          accept="image/jpeg,image/png"
          disabled={uploadingImage}
          onChange={(e) => void handleUploadImage(e.currentTarget)}
        />
        {uploadingImage && (
          <p role="status" className="muted" style={{ marginTop: -4, marginBottom: 10 }}>
            Đang tải ảnh lên và xóa metadata EXIF...
          </p>
        )}

        {imageIds.length > 0 && (
          <div className="thumb-strip">
            {imageIds.map((imgId, idx) => (
              <div key={imgId} className="thumb-item">
                <img src={`/v1/images/${imgId}`} alt={`Ảnh nháp ${idx + 1}`} />
                <button
                  type="button"
                  className="thumb-remove"
                  aria-label={`Xóa ảnh ${idx + 1}`}
                  onClick={() => setImageIds((prev) => prev.filter((id) => id !== imgId))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="muted">Số ảnh đã gắn: {imageIds.length}</p>

        {message && (
          <p role="status" className="alert-box alert-success">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="alert-error">
            {error}
          </p>
        )}
        <button type="submit" className="btn-primary" disabled={submittingDraft || uploadingImage}>
          {submittingDraft ? "Đang lưu..." : uploadingImage ? "Đang tải ảnh..." : "Lưu bản nháp"}
        </button>
      </form>

      {loading ? (
        <div className="grid" role="status" aria-label="Đang tải danh sách tin đấu giá">
          {[1, 2].map((n) => (
            <div key={n} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="skeleton-line" style={{ width: "36%" }} />
              <div className="skeleton-line" style={{ width: "80%", height: 22 }} />
              <div className="skeleton-line" style={{ width: "100%", height: 54 }} />
              <div className="skeleton-line" style={{ width: "70%" }} />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="card muted">Bạn chưa tạo phiên đấu giá nào.</div>
      ) : (
        <>
          <div className="nav-pills" style={{ marginBottom: 16 }}>
            {[
              { value: "", label: "Tất cả", count: items.length },
              { value: "draft", label: "Bản nháp", count: items.filter((a) => a.state === "draft").length },
              { value: "review", label: "Chờ kiểm duyệt", count: items.filter((a) => a.state === "review").length },
              { value: "scheduled", label: "Sắp mở", count: items.filter((a) => a.state === "scheduled").length },
              { value: "live", label: "Đang diễn ra", count: items.filter((a) => a.state === "live").length },
            ].map((chip) => (
              <button
                key={chip.value || "all"}
                type="button"
                aria-pressed={stateFilter === chip.value}
                className={stateFilter === chip.value ? "btn-active" : "btn-ghost"}
                style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                onClick={() => setStateFilter(chip.value)}
              >
                {chip.label} ({chip.count})
              </button>
            ))}
          </div>
          {(() => {
            const visibleItems = items.filter((a) => !stateFilter || a.state === stateFilter);
            if (visibleItems.length === 0) {
              return (
                <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <span className="muted">Không có phiên đấu giá nào khớp bộ lọc trạng thái.</span>
                  <button type="button" className="btn-ghost" onClick={() => setStateFilter("")}>
                    Xem tất cả
                  </button>
                </div>
              );
            }
            return (
              <div className="grid">
                {visibleItems.map((a) => (
            <article key={a.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="auction-meta-row">
                <StatusBadge meta={getAuctionBadgeMeta(a.state)} />
                <span className="muted mono" style={{ fontSize: "0.78rem" }}>
                  v{a.version}
                </span>
              </div>
              <h3 style={{ marginBottom: 0 }}>{a.title ?? "(Chưa có tiêu đề)"}</h3>
              {a.description && editingId !== a.id && (
                <p className="muted line-clamp-2" style={{ margin: 0, lineHeight: 1.5 }}>
                  {a.description}
                </p>
              )}
              {a.startPrice && (
                <div className="price-block">
                  <span className="price-label">Giá khởi điểm</span>
                  <span className="price-value">{formatVnd(a.startPrice)}</span>
                </div>
              )}
              {a.startsAt && a.endsAt && (
                <div className="muted" style={{ fontSize: "0.78rem", lineHeight: 1.5 }}>
                  <div>Mở: {formatVnDateTime(a.startsAt)}</div>
                  <div>Đóng: {formatVnDateTime(a.endsAt)}</div>
                </div>
              )}
              {a.returnReason && (
                <p role="alert" className="alert-error" style={{ margin: 0 }}>
                  Lý do bị trả về: {a.returnReason}
                </p>
              )}
              <div style={{ marginTop: "auto", paddingTop: 6, display: "flex", flexDirection: "column", gap: 8 }}>
                {a.state === "draft" && editingId === a.id && (
                  <div className="price-block" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label htmlFor={`ed-title-${a.id}`} style={{ marginTop: 0 }}>
                      Tiêu đề
                    </label>
                    <input
                      id={`ed-title-${a.id}`}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      style={{ marginBottom: 4 }}
                    />
                    <label htmlFor={`ed-desc-${a.id}`} style={{ marginTop: 0 }}>
                      Mô tả
                    </label>
                    <textarea
                      id={`ed-desc-${a.id}`}
                      rows={2}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      style={{ marginBottom: 4 }}
                    />
                    <label htmlFor={`ed-price-${a.id}`} style={{ marginTop: 0 }}>
                      Giá mở (VND)
                    </label>
                    <input
                      id={`ed-price-${a.id}`}
                      className="mono"
                      value={editStartPrice}
                      onChange={(e) => setEditStartPrice(e.target.value)}
                      style={{ marginBottom: 4 }}
                    />
                    <label htmlFor={`ed-inc-${a.id}`} style={{ marginTop: 0 }}>
                      Bước giá (VND)
                    </label>
                    <input
                      id={`ed-inc-${a.id}`}
                      className="mono"
                      value={editIncrement}
                      onChange={(e) => setEditIncrement(e.target.value)}
                      style={{ marginBottom: 8 }}
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ flex: 1 }}
                        disabled={busyId === a.id}
                        onClick={() => void handleSaveEdit(a.id)}
                      >
                        {busyId === a.id ? "Đang lưu..." : "Lưu sửa"}
                      </button>
                      <button type="button" className="btn-ghost" disabled={busyId === a.id} onClick={() => setEditingId(null)}>
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
                {a.state === "draft" && editingId !== a.id && (
                  <>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ width: "100%" }}
                      disabled={busyId === a.id}
                      onClick={() => {
                        setEditingId(a.id);
                        setEditTitle(a.title ?? "");
                        setEditDescription(a.description ?? "");
                        setEditStartPrice(a.startPrice ?? "100000");
                        setEditIncrement(a.increment ?? "10000");
                        setEditVersion(a.version);
                      }}
                    >
                      Chỉnh sửa bản nháp
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ width: "100%" }}
                      disabled={busyId === a.id}
                      onClick={() => void handleAction(a.id, "submit", a.version)}
                    >
                      {busyId === a.id ? "Đang gửi..." : "Gửi kiểm duyệt"}
                    </button>
                  </>
                )}
                {a.state === "review" && (
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ width: "100%" }}
                    disabled={busyId === a.id}
                    onClick={() => void handleAction(a.id, "withdraw", a.version)}
                  >
                    {busyId === a.id ? "Đang xử lý..." : "Rút về bản nháp"}
                  </button>
                )}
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

import { formatVnd } from "@auction/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiFetch, setCsrfToken } from "./api/client";
import { formatCountdown } from "./lib/format";
import { AuctionDetailPage } from "./pages/AuctionDetailPage";
import { ModerationPage } from "./pages/ModerationPage";
import { OperationsPage } from "./pages/OperationsPage";
import { OrdersPage } from "./pages/OrdersPage";
import { SellerAuctionsPage } from "./pages/SellerAuctionsPage";

const queryClient = new QueryClient();

interface SessionInfo {
  account: { id: string; loginId: string; displayName: string; role: string };
  csrfToken: string;
}

interface CatalogItem {
  id: string;
  title: string;
  displayState: string;
  startPrice: string;
  currentPrice: string | null;
  coverImageId?: string | null;
  endsAt: string;
}

type Tab = "catalog" | "seller" | "moderation" | "orders" | "operations";

function stateBadge(displayState: string) {
  switch (displayState) {
    case "live":
      return (
        <span className="badge badge-live">
          <span className="live-dot" aria-hidden="true" />
          Đang diễn ra
        </span>
      );
    case "scheduled":
      return <span className="badge badge-scheduled">Sắp mở</span>;
    case "closing":
      return <span className="badge badge-closing">Đang chốt</span>;
    case "sold":
      return <span className="badge badge-sold">Đã bán</span>;
    case "cancelled":
      return <span className="badge badge-cancelled">Đã hủy</span>;
    default:
      return <span className="badge badge-neutral">{displayState}</span>;
  }
}

function AuctionApp() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>("catalog");
  const [searchQ, setSearchQ] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<SessionInfo>("/v1/sessions/current")
      .then((s) => {
        setCsrfToken(s.csrfToken);
        setSession(s);
      })
      .catch(() => setSession(null));
  }, []);

  const fetchCatalog = async (cursor?: string | null) => {
    setLoadingCatalog(true);
    setCatalogError(null);
    const params = new URLSearchParams({ limit: "20" });
    if (searchQ.trim()) params.set("q", searchQ.trim());
    if (stateFilter) params.set("state", stateFilter);
    if (cursor) params.set("cursor", cursor);
    try {
      const res = await apiFetch<{ items: CatalogItem[]; nextCursor: string | null }>(
        `/v1/auctions?${params.toString()}`,
      );
      setItems((prev) => (cursor ? [...prev, ...res.items] : res.items));
      setNextCursor(res.nextCursor);
    } catch {
      setCatalogError("Không tải được danh mục phiên. Vui lòng thử lại.");
    } finally {
      setLoadingCatalog(false);
    }
  };

  useEffect(() => {
    if (session && tab === "catalog") {
      void fetchCatalog(null);
    }
  }, [session, tab, stateFilter]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    try {
      const s = await apiFetch<SessionInfo>("/v1/sessions", {
        method: "POST",
        body: JSON.stringify({ loginId, password }),
      });
      setCsrfToken(s.csrfToken);
      setSession(s);
    } catch {
      setLoginError("Tài khoản hoặc mật khẩu không đúng.");
    }
  };

  const handleLogout = async () => {
    await apiFetch("/v1/sessions/current", { method: "DELETE" }).catch(() => undefined);
    setCsrfToken(null);
    setSession(null);
  };

  if (!session) {
    return (
      <main className="auth-shell">
        <form className="auth-card" onSubmit={(e) => void handleLogin(e)}>
          <span className="brand-kicker">Aurelia Auction · Pilot</span>
          <h1>Sàn Đấu giá Thời gian thực</h1>
          <p className="muted" style={{ marginBottom: 20 }}>
            Đăng nhập bằng tài khoản thành viên được mời để tham gia đặt giá trực tiếp và quản lý phiên.
          </p>
          <label htmlFor="login-id">Mã định danh</label>
          <input
            id="login-id"
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            placeholder="vd: bidder1@pilot.local"
            required
          />
          <label htmlFor="login-pw">Mật khẩu</label>
          <input
            id="login-pw"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            required
          />
          {loginError && (
            <p role="alert" className="alert-error">
              {loginError}
            </p>
          )}
          <button type="submit" className="btn-primary" style={{ width: "100%", marginTop: 6 }}>
            Đăng nhập vào Sàn
          </button>
        </form>
      </main>
    );
  }

  if (selectedId) {
    return (
      <AuctionDetailPage
        auctionId={selectedId}
        currentUserId={session.account.id}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  const role = session.account.role;

  return (
    <main className="container">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-kicker" style={{ marginBottom: 4 }}>
            Aurelia Auction House
          </span>
          <h1>Sàn Đấu giá Thời gian thực</h1>
        </div>

        <nav aria-label="Điều hướng chính" className="nav-pills">
          <button
            type="button"
            className={tab === "catalog" ? "btn-active" : "btn-ghost"}
            onClick={() => setTab("catalog")}
          >
            Danh mục
          </button>
          <button
            type="button"
            className={tab === "seller" ? "btn-active" : "btn-ghost"}
            onClick={() => setTab("seller")}
          >
            Tin của tôi
          </button>
          <button
            type="button"
            className={tab === "orders" ? "btn-active" : "btn-ghost"}
            onClick={() => setTab("orders")}
          >
            Đơn của tôi
          </button>
          {(role === "moderator" || role === "admin") && (
            <button
              type="button"
              className={tab === "moderation" ? "btn-active" : "btn-ghost"}
              onClick={() => setTab("moderation")}
            >
              Kiểm duyệt
            </button>
          )}
          {(role === "operations" || role === "admin") && (
            <button
              type="button"
              className={tab === "operations" ? "btn-active" : "btn-ghost"}
              onClick={() => setTab("operations")}
            >
              Vận hành
            </button>
          )}
        </nav>

        <div className="topbar-user">
          <span>
            <strong>{session.account.displayName}</strong> · <span className="badge badge-neutral">{role}</span>
          </span>
          <button type="button" className="btn-ghost" onClick={() => void handleLogout()}>
            Đăng xuất
          </button>
        </div>
      </header>

      {tab === "catalog" && (
        <section>
          <div className="card filter-bar">
            <div>
              <label htmlFor="q-search">Tìm theo tiêu đề</label>
              <input
                id="q-search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void fetchCatalog(null);
                }}
                placeholder="Nhập tên tác phẩm, món hàng..."
                style={{ marginBottom: 0 }}
              />
            </div>
            <div>
              <label htmlFor="q-state">Lọc trạng thái</label>
              <select
                id="q-state"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                style={{ marginBottom: 0 }}
              >
                <option value="">Tất cả trạng thái công khai</option>
                <option value="scheduled">Sắp mở (scheduled)</option>
                <option value="live">Đang diễn ra (live)</option>
                <option value="closing">Đang chốt (closing)</option>
                <option value="sold">Đã bán (sold)</option>
                <option value="expired">Hết hạn (expired)</option>
                <option value="cancelled">Đã hủy (cancelled)</option>
              </select>
            </div>
            <button type="button" className="btn-primary" onClick={() => void fetchCatalog(null)}>
              Tìm kiếm
            </button>
          </div>

          {loadingCatalog && <p role="status" className="muted">Đang tải danh mục phiên...</p>}
          {catalogError && (
            <div role="alert" className="card alert-error">
              <p style={{ marginTop: 0 }}>{catalogError}</p>
              <button type="button" onClick={() => void fetchCatalog(null)}>
                Thử lại
              </button>
            </div>
          )}
          {!loadingCatalog && !catalogError && items.length === 0 && (
            <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span className="muted">Không có phiên đấu giá nào phù hợp với bộ lọc hiện tại.</span>
              {(searchQ || stateFilter) && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setSearchQ("");
                    setStateFilter("");
                  }}
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          )}

          <div className="grid">
            {items.map((item) => (
              <article key={item.id} className="auction-card">
                {item.coverImageId ? (
                  <img
                    className="auction-thumb"
                    src={`/v1/images/${item.coverImageId}`}
                    alt={item.title}
                    loading="lazy"
                  />
                ) : (
                  <div className="auction-thumb">Phiên đấu giá tuyển chọn</div>
                )}
                <div className="auction-card-body">
                  <div className="auction-meta-row">
                    {stateBadge(item.displayState)}
                    <span className="muted mono" style={{ fontSize: "0.78rem" }}>
                      {item.displayState === "live"
                        ? formatCountdown(item.endsAt, Date.now())
                        : new Date(item.endsAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                    </span>
                  </div>
                  <h2>{item.title}</h2>
                  <div className="price-block">
                    <span className="price-label">
                      {item.currentPrice ? "Giá dẫn đầu hiện tại" : "Giá khởi điểm"}
                    </span>
                    <span className="price-value">{formatVnd(item.currentPrice ?? item.startPrice)}</span>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ marginTop: "auto", width: "100%" }}
                    onClick={() => setSelectedId(item.id)}
                  >
                    Vào phòng đấu giá
                  </button>
                </div>
              </article>
            ))}
          </div>

          {nextCursor && (
            <div style={{ textAlign: "center", marginTop: 24 }}>
              <button type="button" className="btn-ghost" onClick={() => void fetchCatalog(nextCursor)}>
                Tải thêm phiên đấu giá
              </button>
            </div>
          )}
        </section>
      )}

      {tab === "seller" && <SellerAuctionsPage />}
      {tab === "moderation" && <ModerationPage currentUserId={session.account.id} />}
      {tab === "orders" && <OrdersPage />}
      {tab === "operations" && <OperationsPage />}
    </main>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuctionApp />
    </QueryClientProvider>
  );
}

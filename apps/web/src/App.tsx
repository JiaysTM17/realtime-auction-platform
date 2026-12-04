import { formatVnd } from "@auction/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiFetch, setCsrfToken } from "./api/client";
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
  endsAt: string;
}

type Tab = "catalog" | "seller" | "moderation" | "orders" | "operations";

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
      const res = await apiFetch<{ items: CatalogItem[]; nextCursor: string | null }>(`/v1/auctions?${params.toString()}`);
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
      <main className="container">
        <h1>Sàn Đấu giá Thời gian thực (Pilot)</h1>
        <form className="card" onSubmit={(e) => void handleLogin(e)}>
          <h2>Đăng nhập thành viên được mời (S01)</h2>
          <label htmlFor="login-id">Mã định danh</label>
          <input id="login-id" value={loginId} onChange={(e) => setLoginId(e.target.value)} required />
          <label htmlFor="login-pw">Mật khẩu</label>
          <input id="login-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {loginError && <p role="alert">{loginError}</p>}
          <button type="submit">Đăng nhập</button>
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
      <header className="card">
        <h1>Sàn Đấu giá Thời gian thực</h1>
        <p>Xin chào: <strong>{session.account.displayName}</strong> ({role})</p>
        <nav aria-label="Điều hướng chính" className="modal-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <button type="button" onClick={() => setTab("catalog")}>Danh mục</button>
          <button type="button" onClick={() => setTab("seller")}>Tin của tôi</button>
          <button type="button" onClick={() => setTab("orders")}>Đơn của tôi</button>
          {(role === "moderator" || role === "admin") && (
            <button type="button" onClick={() => setTab("moderation")}>Kiểm duyệt</button>
          )}
          {(role === "operations" || role === "admin") && (
            <button type="button" onClick={() => setTab("operations")}>Vận hành</button>
          )}
          <button type="button" onClick={() => void handleLogout()}>Đăng xuất</button>
        </nav>
      </header>

      {tab === "catalog" && (
        <section>
          <div className="card">
            <label htmlFor="q-search">Tìm theo tiêu đề</label>
            <input id="q-search" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Nhập tên món hàng..." />
            <label htmlFor="q-state">Lọc trạng thái</label>
            <select id="q-state" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
              <option value="">Tất cả trạng thái công khai</option>
              <option value="scheduled">Sắp mở (scheduled)</option>
              <option value="live">Đang diễn ra (live)</option>
              <option value="closing">Đang chốt (closing)</option>
              <option value="sold">Đã bán (sold)</option>
              <option value="expired">Hết hạn (expired)</option>
              <option value="cancelled">Đã hủy (cancelled)</option>
            </select>
            <button type="button" onClick={() => void fetchCatalog(null)}>Tìm kiếm</button>
          </div>

          {loadingCatalog && <p role="status">Đang tải danh mục...</p>}
          {catalogError && (
            <div role="alert" className="card">
              <p>{catalogError}</p>
              <button type="button" onClick={() => void fetchCatalog(null)}>Thử lại</button>
            </div>
          )}
          {!loadingCatalog && !catalogError && items.length === 0 && (
            <p className="card">Không có phiên đấu giá nào phù hợp.</p>
          )}
          <div className="grid">
            {items.map((item) => (
              <article key={item.id} className="card">
                <h2>{item.title}</h2>
                <p>Trạng thái: <strong>{item.displayState}</strong></p>
                <p>Giá: {formatVnd(item.currentPrice ?? item.startPrice)}</p>
                <button type="button" onClick={() => setSelectedId(item.id)}>Xem chi tiết & Đặt giá</button>
              </article>
            ))}
          </div>
          {nextCursor && (
            <button type="button" onClick={() => void fetchCatalog(nextCursor)}>Tải thêm phiên</button>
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

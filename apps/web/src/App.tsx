import { formatVnd } from "@auction/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from "react";
import { ApiClientError, apiFetch, setCsrfToken } from "./api/client";
import { CountdownSegments } from "./components/CountdownSegments";
import { LotPlaceholder } from "./components/LotPlaceholder";
import { getAuctionBadgeMeta, getRoleLabel, StatusBadge } from "./components/StatusBadge";
import { formatCountdown, formatVnTime } from "./lib/format";
import { useWatchlist } from "./lib/watchlist";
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

function AuctionApp() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [inviteMode, setInviteMode] = useState(false);
  const [inviteToken, setInviteToken] = useState("");
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const [tab, setTab] = useState<Tab>("catalog");
  const [searchQ, setSearchQ] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [sortBy, setSortBy] = useState<"default" | "ending_soon" | "price_desc" | "price_asc">("default");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [onlyWatched, setOnlyWatched] = useState(false);
  const { watchedIds, toggleWatch, isWatched } = useWatchlist();
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const m = window.location.hash.match(/^#auction=([0-9a-f-]+)$/i);
    return m?.[1] ?? null;
  });
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const onHashChange = () => {
      const m = window.location.hash.match(/^#auction=([0-9a-f-]+)$/i);
      setSelectedId(m?.[1] ?? null);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (selectedId) {
      window.location.hash = `auction=${selectedId}`;
      window.scrollTo({ top: 0 });
    } else if (window.location.hash.startsWith("#auction=")) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [selectedId]);

  useEffect(() => {
    if (!session || selectedId) return;
    const labels: Record<Tab, string> = {
      catalog: "Danh mục",
      seller: "Tin của tôi",
      orders: "Đơn của tôi",
      moderation: "Kiểm duyệt",
      operations: "Vận hành",
    };
    document.title = `${labels[tab]} — Aurelia Auction`;
  }, [session, tab, selectedId]);

  useEffect(() => {
    if (tab !== "catalog" || selectedId) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [tab, selectedId]);

  useEffect(() => {
    void apiFetch<SessionInfo>("/v1/sessions/current")
      .then((s) => {
        setCsrfToken(s.csrfToken);
        setSession(s);
      })
      .catch(() => setSession(null))
      .finally(() => setCheckingSession(false));
  }, []);

  const fetchCatalog = async (cursor?: string | null, overrides?: { q?: string; state?: string }) => {
    setLoadingCatalog(true);
    setCatalogError(null);
    const qVal = overrides?.q !== undefined ? overrides.q : searchQ;
    const stateVal = overrides?.state !== undefined ? overrides.state : stateFilter;
    const params = new URLSearchParams({ limit: "20" });
    if (qVal.trim()) params.set("q", qVal.trim());
    if (stateVal) params.set("state", stateVal);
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
    setSubmittingAuth(true);
    try {
      const s = await apiFetch<SessionInfo>("/v1/sessions", {
        method: "POST",
        body: JSON.stringify({ loginId, password }),
      });
      setCsrfToken(s.csrfToken);
      setSession(s);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setLoginError("Tài khoản hoặc mật khẩu không đúng.");
      } else if (err instanceof ApiClientError && err.status < 500) {
        setLoginError(err.payload.message);
      } else {
        setLoginError("Không thể kết nối tới máy chủ API (cổng 3000). Vui lòng kiểm tra backend.");
      }
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await apiFetch("/v1/sessions/current", { method: "DELETE" }).catch(() => undefined);
      setCsrfToken(null);
      setSession(null);
      setSelectedId(null);
      setTab("catalog");
      setItems([]);
      document.title = "Aurelia Auction — Sàn Đấu giá Thời gian thực";
    } finally {
      setLoggingOut(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setInviteSuccess(null);
    setSubmittingAuth(true);
    try {
      await apiFetch("/v1/invites/accept", {
        method: "POST",
        body: JSON.stringify({ token: inviteToken.trim(), password }),
      });
      setInviteSuccess("Kích hoạt tài khoản thành công! Vui lòng đăng nhập bằng mã định danh và mật khẩu vừa đặt.");
      setInviteMode(false);
      setInviteToken("");
      setPassword("");
    } catch {
      setLoginError("Mã mời không hợp lệ, đã hết hạn hoặc mật khẩu dưới 10 ký tự.");
    } finally {
      setSubmittingAuth(false);
    }
  };

  if (checkingSession) {
    return (
      <main className="auth-shell">
        <div className="auth-card" role="status" aria-label="Đang khôi phục phiên làm việc" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <span className="brand-kicker">Aurelia Auction · Pilot</span>
          <div className="skeleton-line" style={{ width: "68%", height: 26 }} />
          <div className="skeleton-line" style={{ width: "100%" }} />
          <div className="skeleton-line" style={{ width: "88%" }} />
          <div className="skeleton-line" style={{ width: "100%", height: 42, marginTop: 8 }} />
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth-shell">
        <div className="auth-split">
          <aside className="auth-editorial">
            <div>
              <span className="brand-kicker" style={{ color: "var(--gold-bright)" }}>
                Aurelia Auction House · Est. 2026
              </span>
              <h1>Phòng Đấu Giá Tuyển Chọn Thời Gian Thực</h1>
              <p className="auth-editorial-lead">
                Không gian giao dịch tài sản và tác phẩm tuyển chọn với cơ chế khớp lệnh nguyên tử, đồng bộ giá trực
                tiếp theo từng mili-giây và minh bạch lịch sử đặt giá ẩn danh.
              </p>
            </div>
            <ul className="auth-pillars">
              <li>
                <div>
                  <strong>Đồng bộ SSE trực tiếp</strong>
                  <span>Cập nhật giá dẫn đầu và trạng thái phiên tức thì không cần tải lại trang.</span>
                </div>
              </li>
              <li>
                <div>
                  <strong>Khớp lệnh nguyên tử PostgreSQL</strong>
                  <span>Chống trùng lệnh với Idempotency-Key và khóa dòng dữ liệu chuẩn sàn giao dịch.</span>
                </div>
              </li>
              <li>
                <div>
                  <strong>Hồ sơ lô hàng &amp; Lưu theo dõi</strong>
                  <span>Theo dõi tiến trình đặt giá, biểu đồ biến động và giờ đóng cố định UTC+7.</span>
                </div>
              </li>
            </ul>
          </aside>
          <form
            className="auth-card"
            onSubmit={(e) => void (inviteMode ? handleAcceptInvite(e) : handleLogin(e))}
          >
            <span className="brand-kicker">Cổng Thành Viên · Pilot</span>
            <h2 style={{ fontSize: "1.65rem", marginBottom: 8 }}>
              {inviteMode ? "Kích hoạt Tài khoản" : "Đăng nhập Phòng Đấu Giá"}
            </h2>
            <p className="muted" style={{ marginBottom: 20 }}>
              {inviteMode
                ? "Nhập mã mời từ quản trị viên và đặt mật khẩu tối thiểu 10 ký tự để kích hoạt."
                : "Đăng nhập bằng tài khoản thành viên được mời để tham gia đặt giá trực tiếp và quản lý phiên."}
            </p>

          {inviteMode ? (
            <>
              <label htmlFor="inv-token">Mã mời kích hoạt</label>
              <input
                id="inv-token"
                className="mono"
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="Dán mã mời tại đây..."
                required
              />
              <label htmlFor="inv-pw">Mật khẩu mới (tối thiểu 10 ký tự)</label>
              <input
                id="inv-pw"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                required
              />
            </>
          ) : (
            <>
              <label htmlFor="login-id">Mã định danh</label>
              <input
                id="login-id"
                autoComplete="username"
                value={loginId}
                onChange={(e) => {
                  setLoginId(e.target.value);
                  if (loginError) setLoginError(null);
                }}
                placeholder="vd: bidder1@pilot.local"
                required
              />
              <label htmlFor="login-pw">Mật khẩu</label>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, marginBottom: 12 }}>
                <input
                  id="login-pw"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (loginError) setLoginError(null);
                  }}
                  placeholder="••••••••••••"
                  required
                  style={{ margin: 0, flex: 1 }}
                />
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  onClick={() => setShowPassword((v) => !v)}
                  style={{ padding: "10px 12px", fontSize: "0.82rem", flexShrink: 0 }}
                >
                  {showPassword ? "Ẩn" : "Hiện"}
                </button>
              </div>
            </>
          )}

          {inviteSuccess && (
            <p role="status" className="alert-box alert-success">
              {inviteSuccess}
            </p>
          )}
          {loginError && (
            <p role="alert" className="alert-error">
              {loginError}
            </p>
          )}
          <button type="submit" className="btn-primary" disabled={submittingAuth} style={{ width: "100%", marginTop: 6 }}>
            {submittingAuth
              ? inviteMode
                ? "Đang kích hoạt..."
                : "Đang đăng nhập..."
              : inviteMode
                ? "Kích hoạt tài khoản"
                : "Đăng nhập vào Sàn"}
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ width: "100%", marginTop: 10 }}
            onClick={() => {
              setInviteMode((v) => !v);
              setLoginError(null);
            }}
          >
            {inviteMode ? "← Quay lại đăng nhập" : "Có mã mời? Kích hoạt tài khoản"}
          </button>
        </form>
        </div>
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
  const liveCount = items.filter((i) => i.displayState === "live" || i.displayState === "closing").length;

  const displayedItems = [...items]
    .filter((item) => !onlyWatched || isWatched(item.id))
    .sort((a, b) => {
      if (sortBy === "ending_soon") {
        return Date.parse(a.endsAt) - Date.parse(b.endsAt);
      }
      if (sortBy === "price_desc") {
        const pa = BigInt(a.currentPrice ?? a.startPrice);
        const pb = BigInt(b.currentPrice ?? b.startPrice);
        return pb > pa ? 1 : pb < pa ? -1 : 0;
      }
      if (sortBy === "price_asc") {
        const pa = BigInt(a.currentPrice ?? a.startPrice);
        const pb = BigInt(b.currentPrice ?? b.startPrice);
        return pa > pb ? 1 : pa < pb ? -1 : 0;
      }
      return 0;
    });

  const featuredLot =
    !searchQ.trim() && !stateFilter && !onlyWatched
      ? items.find((i) => i.displayState === "closing") ??
        items.find((i) => i.displayState === "live") ??
        items[0] ??
        null
      : null;

  return (
    <>
      <div className="saleroom-ticker">
        <div className="saleroom-ticker-inner">
          <div className="saleroom-ticker-group">
            <span className="saleroom-ticker-pill">
              <span className="live-dot" aria-hidden="true" />
              Aurelia Saleroom · Trực tuyến
            </span>
            <span className="mono">
              Đang mở: <strong>{liveCount}</strong> lô
            </span>
            <span className="mono">
              Theo dõi: <strong>{watchedIds.length}</strong> lô
            </span>
          </div>
          <div className="saleroom-ticker-group">
            <span>Khớp lệnh nguyên tử · Tiền tệ VND</span>
            <span className="mono">Giờ sàn: {formatVnTime(new Date(nowMs).toISOString())} (UTC+7)</span>
          </div>
        </div>
      </div>

      <main className="container">
        <header className="topbar">
          <div className="topbar-brand">
            <div className="brand-crest" aria-hidden="true">
              A
            </div>
            <div>
              <span className="brand-kicker" style={{ marginBottom: 2 }}>
                Aurelia Auction House
              </span>
              <h1>Sàn Đấu giá Thời gian thực</h1>
            </div>
          </div>

          <nav aria-label="Điều hướng chính" className="masthead-tabs">
            <button
              type="button"
              aria-current={tab === "catalog" ? "page" : undefined}
              className={`masthead-tab ${tab === "catalog" ? "active" : ""}`}
              onClick={() => setTab("catalog")}
            >
              Danh mục lô
            </button>
            <button
              type="button"
              aria-current={tab === "seller" ? "page" : undefined}
              className={`masthead-tab ${tab === "seller" ? "active" : ""}`}
              onClick={() => setTab("seller")}
            >
              Tin của tôi
            </button>
            <button
              type="button"
              aria-current={tab === "orders" ? "page" : undefined}
              className={`masthead-tab ${tab === "orders" ? "active" : ""}`}
              onClick={() => setTab("orders")}
            >
              Đơn của tôi
            </button>
            {(role === "moderator" || role === "admin") && (
              <button
                type="button"
                aria-current={tab === "moderation" ? "page" : undefined}
                className={`masthead-tab ${tab === "moderation" ? "active" : ""}`}
                onClick={() => setTab("moderation")}
              >
                Kiểm duyệt
              </button>
            )}
            {(role === "operations" || role === "admin") && (
              <button
                type="button"
                aria-current={tab === "operations" ? "page" : undefined}
                className={`masthead-tab ${tab === "operations" ? "active" : ""}`}
                onClick={() => setTab("operations")}
              >
                Vận hành
              </button>
            )}
          </nav>

          <div className="topbar-user">
            <span>
              <strong>{session.account.displayName}</strong> ·{" "}
              <span className="badge badge-neutral">{getRoleLabel(role)}</span>
            </span>
            <button type="button" className="btn-ghost" disabled={loggingOut} onClick={() => void handleLogout()}>
              {loggingOut ? "Đang thoát..." : "Đăng xuất"}
            </button>
          </div>
        </header>

      {tab === "catalog" && (
        <section>
          {featuredLot && (
            <article className="featured-lot" aria-label="Phiên đấu giá tâm điểm">
              <div className="featured-lot-media">
                {featuredLot.coverImageId ? (
                  <img
                    src={`/v1/images/${featuredLot.coverImageId}`}
                    alt={featuredLot.title}
                  />
                ) : (
                  <LotPlaceholder lotId={featuredLot.id} title={featuredLot.title} compact />
                )}
                <span className="lot-corner-badge mono">LOT #{featuredLot.id.slice(0, 6).toUpperCase()}</span>
                <button
                  type="button"
                  className={`watch-btn ${isWatched(featuredLot.id) ? "watched" : ""}`}
                  aria-pressed={isWatched(featuredLot.id)}
                  onClick={() => toggleWatch(featuredLot.id)}
                >
                  {isWatched(featuredLot.id) ? "♥ Đang theo dõi" : "♡ Theo dõi"}
                </button>
              </div>
              <div className="featured-lot-body">
                <div>
                  <div className="auction-meta-row" style={{ marginBottom: 12 }}>
                    <span className="brand-kicker" style={{ color: "var(--gold-bright)", marginBottom: 0 }}>
                      Phiên tâm điểm · Curated Lot
                    </span>
                    <StatusBadge meta={getAuctionBadgeMeta(featuredLot.displayState)} />
                  </div>
                  <h2>{featuredLot.title}</h2>
                </div>

                <div className="featured-lot-metrics">
                  <div>
                    <span className="price-label" style={{ color: "rgba(244,239,230,0.68)" }}>
                      {featuredLot.currentPrice ? "Giá dẫn đầu hiện tại" : "Giá khởi điểm"}
                    </span>
                    <span className="price-value mono" style={{ color: "var(--gold-bright)", fontSize: "1.45rem" }}>
                      {formatVnd(featuredLot.currentPrice ?? featuredLot.startPrice)}
                    </span>
                  </div>
                  <div>
                    <span className="price-label" style={{ color: "rgba(244,239,230,0.68)" }}>
                      Thời gian còn lại
                    </span>
                    <CountdownSegments
                      endsAt={featuredLot.endsAt}
                      nowMs={nowMs}
                      displayState={featuredLot.displayState}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => setSelectedId(featuredLot.id)}
                  >
                    Vào phòng đấu giá →
                  </button>
                </div>
              </div>
            </article>
          )}

          <div className="card filter-bar">
            <div>
              <label htmlFor="q-search">Tìm theo tiêu đề hoặc mã lô</label>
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
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn-primary" disabled={loadingCatalog} onClick={() => void fetchCatalog(null)}>
                {loadingCatalog ? "Đang tìm..." : "Tìm kiếm"}
              </button>
              {(searchQ.trim() || stateFilter || onlyWatched) && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setSearchQ("");
                    setStateFilter("");
                    setOnlyWatched(false);
                    void fetchCatalog(null, { q: "", state: "" });
                  }}
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>

          <div className="catalog-toolbar">
            <div className="nav-pills" style={{ marginBottom: 0 }}>
              {[
                { value: "", label: "Tất cả" },
                { value: "live", label: "Đang diễn ra" },
                { value: "closing", label: "Đang chốt" },
                { value: "scheduled", label: "Sắp mở" },
                { value: "sold", label: "Đã bán" },
              ].map((chip) => (
                <button
                  key={chip.value || "all"}
                  type="button"
                  aria-pressed={!onlyWatched && stateFilter === chip.value}
                  className={!onlyWatched && stateFilter === chip.value ? "btn-active" : "btn-ghost"}
                  style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                  onClick={() => {
                    setOnlyWatched(false);
                    setStateFilter(chip.value);
                  }}
                >
                  {chip.label}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={onlyWatched}
                className={onlyWatched ? "btn-active" : "btn-ghost"}
                style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                onClick={() => setOnlyWatched((v) => !v)}
              >
                ♥ Đang theo dõi ({watchedIds.length})
              </button>
            </div>
            <div className="catalog-controls-right">
              {!loadingCatalog && displayedItems.length > 0 && (
                <span className="muted" style={{ fontSize: "0.82rem" }}>
                  <strong className="mono">{displayedItems.length}</strong> lô
                </span>
              )}
              <select
                aria-label="Sắp xếp danh mục"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              >
                <option value="default">Sắp xếp: Mặc định</option>
                <option value="ending_soon">Sắp đóng trước</option>
                <option value="price_desc">Giá cao → thấp</option>
                <option value="price_asc">Giá thấp → cao</option>
              </select>
              <button
                type="button"
                aria-pressed={viewMode === "grid"}
                className={viewMode === "grid" ? "btn-active" : "btn-ghost"}
                style={{ padding: "6px 11px", fontSize: "0.8rem" }}
                onClick={() => setViewMode("grid")}
              >
                Lưới
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "table"}
                className={viewMode === "table" ? "btn-active" : "btn-ghost"}
                style={{ padding: "6px 11px", fontSize: "0.8rem" }}
                onClick={() => setViewMode("table")}
              >
                Bảng sàn
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={loadingCatalog}
                onClick={() => void fetchCatalog(null)}
                style={{ padding: "6px 12px", fontSize: "0.82rem" }}
              >
                {loadingCatalog ? "Đang tải..." : "Làm mới"}
              </button>
            </div>
          </div>

          {loadingCatalog && items.length === 0 && (
            <div className="grid" role="status" aria-label="Đang tải danh mục phiên">
              {[1, 2, 3].map((n) => (
                <div key={n} className="auction-card" style={{ padding: 20, gap: 12 }}>
                  <div className="skeleton-line" style={{ height: 150, borderRadius: 10 }} />
                  <div className="skeleton-line" style={{ width: "40%" }} />
                  <div className="skeleton-line" style={{ width: "85%", height: 20 }} />
                  <div className="skeleton-line" style={{ width: "60%", height: 36 }} />
                </div>
              ))}
            </div>
          )}
          {catalogError && (
            <div role="alert" className="card alert-error">
              <p style={{ marginTop: 0 }}>{catalogError}</p>
              <button type="button" onClick={() => void fetchCatalog(null)}>
                Thử lại
              </button>
            </div>
          )}
          {!loadingCatalog && !catalogError && displayedItems.length === 0 && (
            <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span className="muted">
                {onlyWatched
                  ? "Bạn chưa đánh dấu theo dõi lô hàng nào trong danh mục hiện tại."
                  : "Không có phiên đấu giá nào phù hợp với bộ lọc hiện tại."}
              </span>
              {(searchQ || stateFilter || onlyWatched) && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setSearchQ("");
                    setStateFilter("");
                    setOnlyWatched(false);
                    void fetchCatalog(null, { q: "", state: "" });
                  }}
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          )}

          {viewMode === "grid" ? (
            <div className="grid">
              {displayedItems.map((item) => (
                <article key={item.id} className="auction-card">
                  <div className="auction-thumb-wrap">
                    {item.coverImageId ? (
                      <img
                        className="auction-thumb"
                        src={`/v1/images/${item.coverImageId}`}
                        alt={item.title}
                        loading="lazy"
                      />
                    ) : (
                      <LotPlaceholder lotId={item.id} title={item.title} />
                    )}
                    <span className="lot-corner-badge mono">LOT #{item.id.slice(0, 6).toUpperCase()}</span>
                    <button
                      type="button"
                      className={`watch-btn ${isWatched(item.id) ? "watched" : ""}`}
                      aria-pressed={isWatched(item.id)}
                      aria-label={isWatched(item.id) ? `Bỏ theo dõi ${item.title}` : `Theo dõi ${item.title}`}
                      onClick={() => toggleWatch(item.id)}
                    >
                      {isWatched(item.id) ? "♥ Đang theo dõi" : "♡ Theo dõi"}
                    </button>
                  </div>
                  <div className="auction-card-body">
                    <div className="auction-meta-row">
                      <StatusBadge meta={getAuctionBadgeMeta(item.displayState)} />
                      <span
                        className="muted mono"
                        style={{
                          fontSize: "0.78rem",
                          color: item.displayState === "closing" ? "var(--warn)" : undefined,
                          fontWeight: item.displayState === "closing" ? 700 : undefined,
                        }}
                      >
                        {item.displayState === "live" || item.displayState === "closing"
                          ? formatCountdown(item.endsAt, nowMs)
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
                      Vào phòng đấu giá →
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            displayedItems.length > 0 && (
              <div className="catalog-table-wrap">
                <table className="catalog-table">
                  <thead>
                    <tr>
                      <th>Mã lô</th>
                      <th>Tác phẩm / Tài sản</th>
                      <th>Trạng thái</th>
                      <th>Giá hiện tại</th>
                      <th>Thời gian</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedItems.map((item) => (
                      <tr key={item.id}>
                        <td className="mono" style={{ fontWeight: 700, color: "var(--gold-hover)" }}>
                          #{item.id.slice(0, 6).toUpperCase()}
                        </td>
                        <td>
                          <strong>{item.title}</strong>
                        </td>
                        <td>
                          <StatusBadge meta={getAuctionBadgeMeta(item.displayState)} />
                        </td>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {formatVnd(item.currentPrice ?? item.startPrice)}
                        </td>
                        <td className="mono" style={{ fontSize: "0.82rem" }}>
                          {item.displayState === "live" || item.displayState === "closing"
                            ? formatCountdown(item.endsAt, nowMs)
                            : new Date(item.endsAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                              aria-pressed={isWatched(item.id)}
                              onClick={() => toggleWatch(item.id)}
                            >
                              {isWatched(item.id) ? "♥" : "♡"}
                            </button>
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: "5px 12px", fontSize: "0.78rem" }}
                              onClick={() => setSelectedId(item.id)}
                            >
                              Đấu giá
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {nextCursor && (
            <div style={{ textAlign: "center", marginTop: 24 }}>
              <button type="button" className="btn-ghost" disabled={loadingCatalog} onClick={() => void fetchCatalog(nextCursor)}>
                {loadingCatalog ? "Đang tải thêm..." : "Tải thêm phiên đấu giá"}
              </button>
            </div>
          )}
        </section>
      )}

      {tab === "seller" && <SellerAuctionsPage />}
      {tab === "moderation" && <ModerationPage currentUserId={session.account.id} />}
      {tab === "orders" && <OrdersPage />}
      {tab === "operations" && <OperationsPage />}

        <footer className="site-footer">
          <span>Aurelia Auction House · Real-time SSE &amp; PostgreSQL Row-Locking</span>
          <span className="mono">UTC+7 (Asia/Ho_Chi_Minh)</span>
        </footer>
      </main>
    </>
  );
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("UI Render Error:", error, info);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <main className="auth-shell">
          <div className="auth-card">
            <span className="brand-kicker">Aurelia Auction</span>
            <h1>Đã xảy ra sự cố hiển thị</h1>
            <p className="muted">Vui lòng tải lại trang để khôi phục phiên làm việc.</p>
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              Tải lại trang
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuctionApp />
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

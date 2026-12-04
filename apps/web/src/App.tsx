import { formatVnd } from "@auction/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiFetch, setCsrfToken } from "./api/client";
import { AuctionDetailPage } from "./pages/AuctionDetailPage";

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

function AuctionApp() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<SessionInfo>("/v1/sessions/current")
      .then((s) => {
        setCsrfToken(s.csrfToken);
        setSession(s);
      })
      .catch(() => setSession(null));
  }, []);

  useEffect(() => {
    if (!session) return;
    void apiFetch<{ items: CatalogItem[] }>("/v1/auctions?limit=20")
      .then((res) => setItems(res.items))
      .catch(() => setItems([]));
  }, [session]);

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

  if (!session) {
    return (
      <main className="container">
        <h1>Sàn Đấu giá Thời gian thực (Pilot)</h1>
        <form className="card" onSubmit={(e) => void handleLogin(e)}>
          <h2>Đăng nhập thành viên được mời</h2>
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

  return (
    <main className="container">
      <header className="card">
        <h1>Danh mục Phiên đấu giá</h1>
        <p>Xin chào: <strong>{session.account.displayName}</strong> ({session.account.role})</p>
      </header>
      <section className="grid">
        {items.map((item) => (
          <article key={item.id} className="card">
            <h2>{item.title}</h2>
            <p>Trạng thái: <strong>{item.displayState}</strong></p>
            <p>Giá: {formatVnd(item.currentPrice ?? item.startPrice)}</p>
            <button type="button" onClick={() => setSelectedId(item.id)}>Xem chi tiết & Đặt giá</button>
          </article>
        ))}
      </section>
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

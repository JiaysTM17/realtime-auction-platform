import type {
  AuctionSnapshot,
  BidRecord,
  SseAuctionUpdatedPayload,
} from "@auction/contracts";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";

export type StreamStatus = "connecting" | "connected" | "syncing" | "revoked";

export function safeParseSseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function applyAuctionUpdate(
  currentVersion: number,
  upd: SseAuctionUpdatedPayload,
): "stale" | "gap" | "apply" {
  if (upd.version <= currentVersion) return "stale";
  if (upd.version > currentVersion + 1) return "gap";
  return "apply";
}

export function mergeLatestBid(prev: BidRecord[], latest: BidRecord): BidRecord[] {
  return [latest, ...prev.filter((b) => b.bidId !== latest.bidId)];
}

export function appendBidPage(prev: BidRecord[], incoming: BidRecord[]): BidRecord[] {
  const seen = new Set(prev.map((b) => b.bidId));
  return [...prev, ...incoming.filter((b) => !seen.has(b.bidId))];
}

export function useAuctionStream(auctionId: string) {
  const [snapshot, setSnapshot] = useState<AuctionSnapshot | null>(null);
  const [bids, setBids] = useState<BidRecord[]>([]);
  const [nextBidCursor, setNextBidCursor] = useState<string | null>(null);
  const [loadingMoreBids, setLoadingMoreBids] = useState(false);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>("connecting");
  const versionRef = useRef<number>(0);

  useEffect(() => {
    setSnapshot(null);
    setBids([]);
    setNextBidCursor(null);
    versionRef.current = 0;
    let closed = false;
    let es: EventSource | null = null;
    let watchdog: ReturnType<typeof setTimeout> | null = null;

    const loadBids = async () => {
      try {
        const res = await apiFetch<{ items: BidRecord[]; nextCursor: string | null }>(
          `/v1/auctions/${auctionId}/bids?limit=20`,
        );
        if (!closed) {
          setBids(res.items);
          setNextBidCursor(res.nextCursor);
        }
      } catch {
        // Ignore transient fetch error
      }
    };

    const refreshSnapshot = async () => {
      try {
        const snap = await apiFetch<AuctionSnapshot>(`/v1/auctions/${auctionId}`);
        if (!closed) {
          versionRef.current = snap.version;
          setSnapshot(snap);
        }
        await loadBids();
      } catch {
        // Handled by reconnect
      }
    };

    const resetWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        if (closed) return;
        setStreamStatus("syncing");
        es?.close();
        void refreshSnapshot().then(() => {
          if (!closed) connect();
        });
      }, 25_000); // Timeout 25 giây theo đặc tả P06
    };

    const connect = () => {
      if (closed) return;
      setStreamStatus("connecting");
      es = new EventSource(`/v1/auctions/${auctionId}/events`, { withCredentials: true });

      es.addEventListener("snapshot", (ev) => {
        const snap = safeParseSseJson<AuctionSnapshot>((ev as MessageEvent).data);
        if (!snap) return;
        versionRef.current = snap.version;
        setSnapshot(snap);
        setStreamStatus("connected");
        resetWatchdog();
        void loadBids();
      });

      es.addEventListener("auction.updated", (ev) => {
        const upd = safeParseSseJson<SseAuctionUpdatedPayload>((ev as MessageEvent).data);
        if (!upd) return;
        resetWatchdog();
        const decision = applyAuctionUpdate(versionRef.current, upd);
        if (decision === "stale") return;
        if (decision === "gap") {
          void refreshSnapshot();
          return;
        }

        versionRef.current = upd.version;
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                version: upd.version,
                state: upd.state,
                displayState: upd.displayState,
                currentPrice: upd.currentPrice,
                leadingBidId: upd.leadingBidId,
                minimum: upd.minimum,
                bidAvailability: upd.bidAvailability,
                publicCancelReason: upd.publicCancelReason,
              }
            : prev,
        );
        if (upd.latestBid) {
          setBids((prev) => mergeLatestBid(prev, upd.latestBid!));
        }
      });

      es.addEventListener("heartbeat", (ev) => {
        const hb = safeParseSseJson<{ dbVersion: number }>((ev as MessageEvent).data);
        if (!hb) return;
        setStreamStatus("connected");
        resetWatchdog();
        if (hb.dbVersion > versionRef.current) {
          void refreshSnapshot();
        }
      });

      es.addEventListener("stream.revoked", () => {
        closed = true;
        setStreamStatus("revoked");
        if (watchdog) clearTimeout(watchdog);
        es?.close();
      });

      es.onerror = () => {
        if (!closed) setStreamStatus("syncing");
      };
    };

    connect();
    return () => {
      closed = true;
      if (watchdog) clearTimeout(watchdog);
      es?.close();
    };
  }, [auctionId]);

  const loadMoreBids = async () => {
    if (!nextBidCursor || loadingMoreBids) return;
    setLoadingMoreBids(true);
    try {
      const res = await apiFetch<{ items: BidRecord[]; nextCursor: string | null }>(
        `/v1/auctions/${auctionId}/bids?limit=20&cursor=${encodeURIComponent(nextBidCursor)}`,
      );
      setBids((prev) => appendBidPage(prev, res.items));
      setNextBidCursor(res.nextCursor);
    } catch {
      // Ignore transient pagination error
    } finally {
      setLoadingMoreBids(false);
    }
  };

  return {
    snapshot,
    bids,
    hasMoreBids: nextBidCursor !== null,
    loadingMoreBids,
    loadMoreBids,
    streamStatus,
  };
}

import type {
  AuctionSnapshot,
  BidRecord,
  SseAuctionUpdatedPayload,
} from "@auction/contracts";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";

export type StreamStatus = "connecting" | "connected" | "syncing" | "revoked";

export function useAuctionStream(auctionId: string) {
  const [snapshot, setSnapshot] = useState<AuctionSnapshot | null>(null);
  const [bids, setBids] = useState<BidRecord[]>([]);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>("connecting");
  const versionRef = useRef<number>(0);

  useEffect(() => {
    let closed = false;
    let es: EventSource | null = null;
    let watchdog: ReturnType<typeof setTimeout> | null = null;

    const loadBids = async () => {
      try {
        const res = await apiFetch<{ items: BidRecord[] }>(`/v1/auctions/${auctionId}/bids?limit=20`);
        if (!closed) setBids(res.items);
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
        const snap = JSON.parse((ev as MessageEvent).data) as AuctionSnapshot;
        versionRef.current = snap.version;
        setSnapshot(snap);
        setStreamStatus("connected");
        resetWatchdog();
        void loadBids();
      });

      es.addEventListener("auction.updated", (ev) => {
        const upd = JSON.parse((ev as MessageEvent).data) as SseAuctionUpdatedPayload;
        resetWatchdog();
        // Chống lùi version
        if (upd.version <= versionRef.current) return;

        // Phát hiện hụt sự kiện (Gap Detection)
        if (upd.version > versionRef.current + 1) {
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
          setBids((prev) => [upd.latestBid!, ...prev.filter((b) => b.bidId !== upd.latestBid!.bidId)]);
        }
      });

      es.addEventListener("heartbeat", (ev) => {
        const hb = JSON.parse((ev as MessageEvent).data) as { dbVersion: number };
        setStreamStatus("connected");
        resetWatchdog();
        if (hb.dbVersion > versionRef.current) {
          void refreshSnapshot();
        }
      });

      es.addEventListener("stream.revoked", () => {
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

  return { snapshot, bids, streamStatus };
}

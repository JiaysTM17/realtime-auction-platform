import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "aurelia.watchlist.v1";

export function readWatchlistIds(): string[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function writeWatchlistIds(ids: string[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function useWatchlist() {
  const [watchedIds, setWatchedIds] = useState<string[]>(() => readWatchlistIds());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setWatchedIds(readWatchlistIds());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleWatch = useCallback((auctionId: string) => {
    setWatchedIds((prev) => {
      const exists = prev.includes(auctionId);
      const next = exists ? prev.filter((id) => id !== auctionId) : [...prev, auctionId];
      writeWatchlistIds(next);
      return next;
    });
  }, []);

  const isWatched = useCallback((auctionId: string) => watchedIds.includes(auctionId), [watchedIds]);

  return { watchedIds, toggleWatch, isWatched };
}

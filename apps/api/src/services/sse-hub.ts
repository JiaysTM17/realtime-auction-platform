import type { SseAuctionUpdatedPayload } from "@auction/contracts";
import { Redis } from "ioredis";
import { config } from "../config.js";

type Listener = (payload: SseAuctionUpdatedPayload) => void;

class SseHub {
  private sub: Redis | null = null;
  private readonly channels = new Map<string, Set<Listener>>();

  private ensureSubscriber(): Redis {
    if (this.sub) return this.sub;
    const sub = new Redis(config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: null });
    sub.on("error", () => {
      // Prevent unhandled Redis error event from crashing the API process
    });
    sub.on("message", (channel: string, message: string) => {
      const listeners = this.channels.get(channel);
      if (!listeners || listeners.size === 0) return;
      let parsed: SseAuctionUpdatedPayload;
      try {
        parsed = JSON.parse(message) as SseAuctionUpdatedPayload;
      } catch {
        return; // Ignore malformed message
      }
      for (const fn of Array.from(listeners)) {
        try {
          fn(parsed);
        } catch {
          // Isolate listener errors so other SSE subscribers continue receiving events
        }
      }
    });
    this.sub = sub;
    return sub;
  }

  async subscribe(auctionId: string, listener: Listener): Promise<() => Promise<void>> {
    const channel = `auction:${auctionId}:events`;
    let set = this.channels.get(channel);
    const sub = this.ensureSubscriber();
    if (!set) {
      set = new Set();
      this.channels.set(channel, set);
      await sub.subscribe(channel).catch(() => undefined);
    }
    set.add(listener);

    return async () => {
      const current = this.channels.get(channel);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.channels.delete(channel);
        await sub.unsubscribe(channel).catch(() => undefined);
      }
    };
  }
}

export const sseHub = new SseHub();

import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

class FakeRedis extends EventEmitter {
  subscribe = vi.fn().mockResolvedValue(1);
  unsubscribe = vi.fn().mockResolvedValue(1);
}

const fakeRedis = new FakeRedis();

vi.mock("ioredis", () => ({
  Redis: vi.fn(() => fakeRedis),
}));

const { sseHub } = await import("./sse-hub.js");

describe("@auction/api — SseHub", () => {
  it("isolates throwing listeners and unsubscribes when last listener leaves", async () => {
    const throwingListener = vi.fn(() => {
      throw new Error("socket closed");
    });
    const healthyListener = vi.fn();

    const unsub1 = await sseHub.subscribe("auc-100", throwingListener);
    const unsub2 = await sseHub.subscribe("auc-100", healthyListener);

    expect(fakeRedis.subscribe).toHaveBeenCalledTimes(1);
    expect(fakeRedis.subscribe).toHaveBeenCalledWith("auction:auc-100:events");

    fakeRedis.emit(
      "message",
      "auction:auc-100:events",
      JSON.stringify({ id: "auc-100", version: 2 }),
    );

    expect(throwingListener).toHaveBeenCalledTimes(1);
    expect(healthyListener).toHaveBeenCalledTimes(1);

    await unsub1();
    expect(fakeRedis.unsubscribe).not.toHaveBeenCalled();

    await unsub2();
    expect(fakeRedis.unsubscribe).toHaveBeenCalledWith("auction:auc-100:events");
  });
});

import Fastify, { type FastifyRequest } from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../lib/crypto.js";

const poolQueryMock = vi.fn();
const withTransactionMock = vi.fn();
const unsubscribeMock = vi.fn();
const subscribeMock = vi.fn().mockResolvedValue(unsubscribeMock);

vi.mock("../db.js", () => ({
  pool: { query: poolQueryMock },
  withTransaction: withTransactionMock,
}));

vi.mock("../services/sse-hub.js", () => ({
  sseHub: { subscribe: subscribeMock },
}));

vi.mock("../middleware/auth.js", () => ({
  requireAuth: async (req: FastifyRequest) => {
    req.actor = {
      id: "00000000-0000-0000-0000-000000000010",
      loginId: "user1",
      displayName: "User One",
      role: "member",
      sessionId: "sess-1",
      csrfSecret: "csrf-ok",
    };
  },
  requireCsrf: async () => undefined,
  requireRole: () => async () => undefined,
}));

const { authRoutes } = await import("./auth.js");
const { eventRoutes } = await import("./events.js");

async function buildApp() {
  const app = Fastify();
  await app.register(authRoutes);
  await app.register(eventRoutes);
  return app;
}

describe("@auction/api — Auth & SSE Event Routes", () => {
  beforeEach(() => {
    poolQueryMock.mockReset();
    withTransactionMock.mockReset();
    subscribeMock.mockClear();
    unsubscribeMock.mockClear();
  });

  it("POST /v1/sessions rejects wrong password with 401 AUTH_REQUIRED", async () => {
    const pwHash = await hashPassword("CorrectPass123!");
    poolQueryMock.mockResolvedValueOnce({
      rows: [
        {
          id: "acc-1",
          login_id: "user1",
          display_name: "User One",
          password_hash: pwHash,
          role: "member",
          status: "active",
        },
      ],
    });

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/v1/sessions",
      payload: { loginId: "user1", password: "WrongPassword!" },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("AUTH_REQUIRED");
  });

  it("POST /v1/sessions issues session cookie & csrfToken on valid login", async () => {
    const pwHash = await hashPassword("CorrectPass123!");
    poolQueryMock
      .mockResolvedValueOnce({
        rows: [
          {
            id: "acc-1",
            login_id: "user1",
            display_name: "User One",
            password_hash: pwHash,
            role: "member",
            status: "active",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }); // INSERT user_session

    const app = await buildApp();
    await app.register((await import("@fastify/cookie")).default);
    const res = await app.inject({
      method: "POST",
      url: "/v1/sessions",
      payload: { loginId: "user1", password: "CorrectPass123!" },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.account.loginId).toBe("user1");
    expect(body.csrfToken).toBeTypeOf("string");
    expect(res.headers["set-cookie"]).toBeDefined();
  });

  it("POST /v1/invites/accept rejects invalid or expired invite token", async () => {
    withTransactionMock.mockImplementationOnce(async (fn) => {
      const client = { query: vi.fn().mockResolvedValueOnce({ rows: [] }) };
      return fn(client);
    });

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/v1/invites/accept",
      payload: { token: "invalid-token-123456", password: "StrongPassword123!" },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("INVALID_INPUT");
  });

  it("GET /v1/auctions/:id/events rejects non-UUID id without subscribing to Redis", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/v1/auctions/bad-uuid/events",
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
    expect(subscribeMock).not.toHaveBeenCalled();
  });

  it("GET /v1/auctions/:id/events unsubscribes when snapshot throws", async () => {
    const auctionId = "00000000-0000-0000-0000-000000000011";
    poolQueryMock.mockRejectedValueOnce(new Error("DB timeout"));

    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: `/v1/auctions/${auctionId}/events`,
    });

    expect(res.statusCode).toBe(500);
    expect(subscribeMock).toHaveBeenCalledTimes(1);
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });
});

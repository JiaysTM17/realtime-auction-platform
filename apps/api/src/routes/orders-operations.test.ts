import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const poolQueryMock = vi.fn();
const withTransactionMock = vi.fn();

let currentRole: "member" | "operations" | "admin" = "admin";
let currentActorId = "00000000-0000-0000-0000-000000000099";

vi.mock("../db.js", () => ({
  pool: { query: poolQueryMock },
  withTransaction: withTransactionMock,
}));

vi.mock("../middleware/auth.js", () => ({
  requireAuth: async (req: FastifyRequest) => {
    req.actor = {
      id: currentActorId,
      loginId: "actor1",
      displayName: "Actor One",
      role: currentRole,
      sessionId: "sess-1",
      csrfSecret: "csrf-ok",
    };
  },
  requireCsrf: async () => undefined,
  requireRole:
    (...roles: string[]) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!req.actor || !roles.includes(req.actor.role)) {
        return reply.status(403).send({
          error: { code: "FORBIDDEN", message: "Forbidden", correlationId: String(req.id) },
        });
      }
    },
}));

const { orderRoutes } = await import("./orders.js");
const { operationRoutes } = await import("./operations.js");

async function buildApp() {
  const app = Fastify();
  await app.register(orderRoutes);
  await app.register(operationRoutes);
  return app;
}

describe("@auction/api — Orders & Operations Routes", () => {
  beforeEach(() => {
    poolQueryMock.mockReset();
    withTransactionMock.mockReset();
    currentRole = "admin";
    currentActorId = "00000000-0000-0000-0000-000000000099";
  });

  it("rejects non-UUID auctionId in GET /v1/me/orders with 422", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/v1/me/orders?auctionId=not-a-uuid",
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("INVALID_INPUT");
  });

  it("returns 404 for non-UUID order id without hitting DB", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/v1/orders/bad-id",
    });
    expect(res.statusCode).toBe(404);
    expect(poolQueryMock).not.toHaveBeenCalled();
  });

  it("hides order from unrelated member with 404 NOT_FOUND", async () => {
    currentRole = "member";
    currentActorId = "00000000-0000-0000-0000-000000000011";
    const orderId = "00000000-0000-0000-0000-000000000050";

    poolQueryMock.mockResolvedValueOnce({
      rows: [
        {
          id: orderId,
          auction_id: "00000000-0000-0000-0000-000000000001",
          winning_bid_id: "00000000-0000-0000-0000-000000000002",
          buyer_id: "00000000-0000-0000-0000-000000000022",
          seller_id: "00000000-0000-0000-0000-000000000033",
          final_amount: "500000",
          status: "new",
          resolve_reason: null,
          version: 1,
          created_at: new Date("2026-12-05T00:00:00Z"),
          updated_at: new Date("2026-12-05T00:00:00Z"),
        },
      ],
    });

    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: `/v1/orders/${orderId}` });
    expect(res.statusCode).toBe(404);
  });

  it("resolves new order and writes audit log with incremented version", async () => {
    currentRole = "operations";
    const orderId = "00000000-0000-0000-0000-000000000050";
    const clientQuery = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ status: "new", version: 1 }] })
      .mockResolvedValueOnce({ rows: [{ version: 2 }] })
      .mockResolvedValueOnce({ rows: [] });

    withTransactionMock.mockImplementationOnce(async (fn) => fn({ query: clientQuery }));

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: `/v1/orders/${orderId}/resolve`,
      payload: { expectedVersion: 1, action: "complete", reason: "Giao hàng thành công" },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: orderId, status: "completed", version: 2 });
    expect(clientQuery).toHaveBeenCalledTimes(3);
  });

  it("blocks admin from locking their own account", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: `/v1/operations/accounts/${currentActorId}/lock`,
      payload: { reason: "Test self lock" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("FORBIDDEN");
    expect(withTransactionMock).not.toHaveBeenCalled();
  });

  it("maps duplicate loginId (23505) to 409 VERSION_CONFLICT on invite creation", async () => {
    withTransactionMock.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "23505" }));

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/v1/operations/accounts",
      payload: { loginId: "existing_user", displayName: "Existing", role: "member" },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("VERSION_CONFLICT");
  });

  it("enforces RBAC and returns flag status in GET /v1/operations/flags/bidding_frozen", async () => {
    currentRole = "member";
    const app = await buildApp();
    const forbidden = await app.inject({ method: "GET", url: "/v1/operations/flags/bidding_frozen" });
    expect(forbidden.statusCode).toBe(403);

    currentRole = "operations";
    poolQueryMock.mockResolvedValueOnce({
      rows: [{ flag_key: "bidding_frozen", enabled: true, reason: "Maintenance", updated_at: new Date("2026-12-07T00:00:00Z") }],
    });
    const ok = await app.inject({ method: "GET", url: "/v1/operations/flags/bidding_frozen" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({
      flagKey: "bidding_frozen",
      enabled: true,
      reason: "Maintenance",
      updatedAt: "2026-12-07T00:00:00.000Z",
    });
  });

  it("validates status filter and lists orders in GET /v1/operations/orders", async () => {
    currentRole = "operations";
    const app = await buildApp();
    const bad = await app.inject({ method: "GET", url: "/v1/operations/orders?status=invalid" });
    expect(bad.statusCode).toBe(422);

    poolQueryMock.mockResolvedValueOnce({
      rows: [
        {
          id: "00000000-0000-0000-0000-000000000051",
          auction_id: "00000000-0000-0000-0000-000000000001",
          winning_bid_id: "00000000-0000-0000-0000-000000000002",
          buyer_id: "00000000-0000-0000-0000-000000000022",
          seller_id: "00000000-0000-0000-0000-000000000033",
          final_amount: "750000",
          status: "new",
          resolve_reason: null,
          version: 1,
          created_at: new Date("2026-12-07T01:00:00Z"),
          updated_at: new Date("2026-12-07T01:00:00Z"),
        },
      ],
    });
    const ok = await app.inject({ method: "GET", url: "/v1/operations/orders?status=new" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().items).toHaveLength(1);
    expect(ok.json().items[0].finalAmount).toBe("750000");
  });
});

import Fastify, { type FastifyRequest } from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../lib/crypto.js";

const poolQueryMock = vi.fn();
const withTransactionMock = vi.fn();

vi.mock("../db.js", () => ({
  pool: { query: poolQueryMock },
  withTransaction: withTransactionMock,
}));

vi.mock("../middleware/auth.js", () => ({
  requireAuth: async (req: FastifyRequest) => {
    req.actor = {
      id: "bidder-1",
      loginId: "bidder1",
      displayName: "Bidder One",
      role: "member",
      sessionId: "sess-1",
      csrfSecret: "csrf-ok",
    };
  },
  requireCsrf: async () => undefined,
}));

const { bidRoutes } = await import("./bids.js");

async function buildApp() {
  const app = Fastify();
  await app.register(bidRoutes);
  return app;
}

describe("@auction/api — POST /v1/auctions/:id/bids", () => {
  beforeEach(() => {
    poolQueryMock.mockReset();
    withTransactionMock.mockReset();
  });

  it("rejects missing Idempotency-Key with 422 INVALID_INPUT", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/v1/auctions/00000000-0000-0000-0000-000000000001/bids",
      payload: { amount: "100000" },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("INVALID_INPUT");
  });

  it("returns 503 BIDDING_FROZEN when kill switch is enabled", async () => {
    const auctionId = "00000000-0000-0000-0000-000000000001";
    poolQueryMock.mockResolvedValueOnce({ rows: [{ enabled: true }] });

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: `/v1/auctions/${auctionId}/bids`,
      headers: { "idempotency-key": "idem-key-123456" },
      payload: { amount: "100000" },
    });

    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("BIDDING_FROZEN");
  });

  it("replays cached command_result on matching Idempotency-Key", async () => {
    const auctionId = "00000000-0000-0000-0000-000000000001";
    const requestHash = sha256Hex(`/v1/auctions/${auctionId}/bids:100000`);
    const cachedBody = { bidId: "bid-cached", auction: { id: auctionId, version: 2 } };

    poolQueryMock.mockResolvedValueOnce({ rows: [{ enabled: false }] });
    withTransactionMock.mockImplementationOnce(async (fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // INSERT command_result conflict
          .mockResolvedValueOnce({
            rows: [{ request_hash: requestHash, status_code: 200, response_body: cachedBody }],
          }),
      };
      return fn(client);
    });

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: `/v1/auctions/${auctionId}/bids`,
      headers: { "idempotency-key": "idem-key-123456" },
      payload: { amount: "100000" },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(cachedBody);
  });

  it("returns 409 KEY_REUSED when same key has different amount", async () => {
    const auctionId = "00000000-0000-0000-0000-000000000001";
    poolQueryMock.mockResolvedValueOnce({ rows: [{ enabled: false }] });
    withTransactionMock.mockImplementationOnce(async (fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rowCount: 0, rows: [] })
          .mockResolvedValueOnce({
            rows: [
              {
                request_hash: sha256Hex(`/v1/auctions/${auctionId}/bids:100000`),
                status_code: 200,
                response_body: {},
              },
            ],
          }),
      };
      return fn(client);
    });

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: `/v1/auctions/${auctionId}/bids`,
      headers: { "idempotency-key": "idem-key-123456" },
      payload: { amount: "200000" },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("KEY_REUSED");
  });

  it("accepts valid bid, updates auction version, writes outbox & command_result", async () => {
    const auctionId = "00000000-0000-0000-0000-000000000001";
    const now = new Date("2026-12-04T02:05:00Z");
    const startsAt = new Date("2026-12-04T02:00:00Z");
    const endsAt = new Date("2026-12-04T02:10:00Z");

    poolQueryMock.mockResolvedValueOnce({ rows: [{ enabled: false }] });
    const clientQuery = vi
      .fn()
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ actor_id: "bidder-1" }] }) // INSERT command_result
      .mockResolvedValueOnce({
        rows: [
          {
            seller_id: "seller-1",
            state: "approved",
            start_price: "100000",
            increment: "10000",
            starts_at: startsAt,
            ends_at: endsAt,
            version: 1,
            leading_bid_id: null,
            leading_bidder_id: null,
            current_price: null,
          },
        ],
      }) // FOR UPDATE OF a
      .mockResolvedValueOnce({ rows: [{ now }] }) // SELECT clock_timestamp()
      .mockResolvedValueOnce({ rows: [{ alias_label: "Người đấu #BIDD" }] }) // INSERT auction_alias
      .mockResolvedValueOnce({ rows: [] }) // INSERT INTO bid
      .mockResolvedValueOnce({ rows: [] }) // UPDATE auction
      .mockResolvedValueOnce({ rows: [] }) // INSERT INTO outbox
      .mockResolvedValueOnce({ rows: [] }); // UPDATE command_result

    withTransactionMock.mockImplementationOnce(async (fn) => fn({ query: clientQuery }));

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: `/v1/auctions/${auctionId}/bids`,
      headers: { "idempotency-key": "idem-key-valid-1" },
      payload: { amount: "100000" },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.bidId).toBeTypeOf("string");
    expect(body.amount).toBe("100000");
    expect(body.version).toBe(2);
    expect(body.acceptedAt).toBe(now.toISOString());
    expect(clientQuery).toHaveBeenCalledTimes(8);
  });

  it("returns 404 for non-UUID auction id on POST and GET bids", async () => {
    const app = await buildApp();
    const postRes = await app.inject({
      method: "POST",
      url: "/v1/auctions/not-a-uuid/bids",
      headers: { "idempotency-key": "idem-key-123456" },
      payload: { amount: "100000" },
    });
    expect(postRes.statusCode).toBe(404);

    const getRes = await app.inject({
      method: "GET",
      url: "/v1/auctions/not-a-uuid/bids",
    });
    expect(getRes.statusCode).toBe(404);
  });

  it("rejects non-integer cursor in GET /v1/auctions/:id/bids with 422", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/v1/auctions/00000000-0000-0000-0000-000000000001/bids?cursor=abc",
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("INVALID_INPUT");
    expect(poolQueryMock).not.toHaveBeenCalled();
  });
});

import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const poolQueryMock = vi.fn();
const withTransactionMock = vi.fn();

vi.mock("../db.js", () => ({
  pool: { query: poolQueryMock },
  withTransaction: withTransactionMock,
}));

vi.mock("../middleware/auth.js", () => ({
  requireAuth: async (req: FastifyRequest) => {
    req.actor = {
      id: "00000000-0000-0000-0000-000000000010",
      loginId: "seller1",
      displayName: "Seller One",
      role: "member",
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

const { auctionRoutes } = await import("./auctions.js");
const { imageRoutes } = await import("./images.js");

async function buildApp() {
  const app = Fastify();
  await app.register(auctionRoutes);
  await app.register(imageRoutes);
  return app;
}

describe("@auction/api — Auctions & Images Routes", () => {
  beforeEach(() => {
    poolQueryMock.mockReset();
    withTransactionMock.mockReset();
  });

  it("rejects malformed pagination cursor in GET /v1/auctions with 422", async () => {
    const app = await buildApp();
    const badCursor = Buffer.from("invalid-date|not-a-uuid", "utf8").toString("base64url");
    const res = await app.inject({
      method: "GET",
      url: `/v1/auctions?cursor=${badCursor}`,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("INVALID_INPUT");
    expect(poolQueryMock).not.toHaveBeenCalled();
  });

  it("returns 404 for non-UUID auction id in GET /v1/auctions/:id", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/v1/auctions/not-a-uuid",
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
    expect(poolQueryMock).not.toHaveBeenCalled();
  });

  it("hides draft auction from non-owner with 404", async () => {
    const auctionId = "00000000-0000-0000-0000-000000000077";
    poolQueryMock
      .mockResolvedValueOnce({
        rows: [
          {
            id: auctionId,
            title: "Secret Draft",
            description: "Draft desc",
            seller_name: "Other Seller",
            version: 1,
            state: "draft",
            start_price: "100000",
            increment: "10000",
            current_price: null,
            leading_bid_id: null,
            public_cancel_reason: null,
            starts_at: new Date("2026-12-10T02:00:00Z"),
            ends_at: new Date("2026-12-10T03:00:00Z"),
            server_time: new Date("2026-12-05T02:00:00Z"),
            image_ids: [],
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ seller_id: "00000000-0000-0000-0000-000000000099" }],
      });

    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: `/v1/auctions/${auctionId}`,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });

  it("returns 404 for non-UUID image id in GET /v1/images/:id", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/v1/images/bad-uuid",
    });
    expect(res.statusCode).toBe(404);
    expect(poolQueryMock).not.toHaveBeenCalled();
  });

  it("returns 404 when image file is missing on disk (ENOENT)", async () => {
    const imageId = "00000000-0000-0000-0000-000000000088";
    poolQueryMock.mockResolvedValueOnce({
      rows: [
        {
          owner_id: "00000000-0000-0000-0000-000000000010",
          object_key: "nonexistent-file-for-test.jpg",
          mime_type: "image/jpeg",
          auction_state: "approved",
        },
      ],
    });

    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: `/v1/images/${imageId}`,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });

  it("rejects auction submit when endsAt <= startsAt with 422 INVALID_INPUT", async () => {
    const auctionId = "00000000-0000-0000-0000-000000000077";
    withTransactionMock.mockImplementationOnce(async (fn) => {
      const client = {
        query: vi.fn().mockResolvedValueOnce({
          rows: [
            {
              seller_id: "00000000-0000-0000-0000-000000000010",
              state: "draft",
              version: 1,
              title: "Valid Auction Title",
              description: "Valid description with more than twenty characters.",
              start_price: "100000",
              increment: "10000",
              starts_at: new Date("2026-12-10T05:00:00Z"),
              ends_at: new Date("2026-12-10T04:00:00Z"),
              img_count: "1",
            },
          ],
        }),
      };
      return fn(client);
    });

    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: `/v1/auctions/${auctionId}/submit`,
      payload: { expectedVersion: 1 },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("INVALID_INPUT");
  });

  it("returns 404 for non-UUID auction id on submit", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/v1/auctions/not-a-uuid/submit",
      payload: { expectedVersion: 1 },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });
});

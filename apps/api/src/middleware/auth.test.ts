import type { FastifyReply, FastifyRequest } from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const queryMock = vi.fn();

vi.mock("../db.js", () => ({
  pool: { query: queryMock },
}));

const { requireAuth, requireCsrf, requireRole } = await import("./auth.js");

function makeReply() {
  let statusCode = 200;
  let body: unknown = undefined;
  const reply = {
    status(code: number) {
      statusCode = code;
      return reply;
    },
    send(payload: unknown) {
      body = payload;
      return reply;
    },
  } as unknown as FastifyReply;
  return {
    reply,
    getStatus: () => statusCode,
    getBody: () => body as { error?: { code?: string; message?: string } },
  };
}

describe("@auction/api — Auth & CSRF Middleware", () => {
  beforeEach(() => {
    queryMock.mockReset();
  });

  it("requireAuth rejects missing cookie with 401 AUTH_REQUIRED", async () => {
    const req = { id: "req-1", cookies: {} } as unknown as FastifyRequest;
    const { reply, getStatus, getBody } = makeReply();

    await requireAuth(req, reply);
    expect(getStatus()).toBe(401);
    expect(getBody().error?.code).toBe("AUTH_REQUIRED");
  });

  it("requireAuth rejects locked or expired sessions", async () => {
    queryMock.mockResolvedValueOnce({
      rows: [
        {
          id: "acc-1",
          login_id: "user1",
          display_name: "User 1",
          role: "member",
          status: "locked",
          session_id: "sess-1",
          csrf_secret: "secret-123",
        },
      ],
    });
    const req = {
      id: "req-2",
      cookies: { sid: "raw-token" },
    } as unknown as FastifyRequest;
    const { reply, getStatus, getBody } = makeReply();

    await requireAuth(req, reply);
    expect(getStatus()).toBe(401);
    expect(getBody().error?.code).toBe("AUTH_REQUIRED");
    expect(req.actor).toBeUndefined();
  });

  it("requireAuth populates req.actor for active session", async () => {
    queryMock.mockResolvedValueOnce({
      rows: [
        {
          id: "acc-1",
          login_id: "user1",
          display_name: "User 1",
          role: "moderator",
          status: "active",
          session_id: "sess-1",
          csrf_secret: "csrf-abc",
        },
      ],
    });
    const req = {
      id: "req-3",
      cookies: { sid: "raw-token" },
    } as unknown as FastifyRequest;
    const { reply, getStatus } = makeReply();

    await requireAuth(req, reply);
    expect(getStatus()).toBe(200);
    expect(req.actor).toEqual({
      id: "acc-1",
      loginId: "user1",
      displayName: "User 1",
      role: "moderator",
      sessionId: "sess-1",
      csrfSecret: "csrf-abc",
    });
  });

  it("requireCsrf enforces constant-time token match", async () => {
    const baseActor = {
      id: "acc-1",
      loginId: "user1",
      displayName: "User 1",
      role: "member" as const,
      sessionId: "sess-1",
      csrfSecret: "csrf-secret-value-1234",
    };

    const badLenReq = {
      id: "req-4",
      actor: baseActor,
      headers: { "x-csrf-token": "short" },
    } as unknown as FastifyRequest;
    const badLen = makeReply();
    await requireCsrf(badLenReq, badLen.reply);
    expect(badLen.getStatus()).toBe(403);
    expect(badLen.getBody().error?.code).toBe("FORBIDDEN");

    const mismatchReq = {
      id: "req-5",
      actor: baseActor,
      headers: { "x-csrf-token": "csrf-secret-value-9999" },
    } as unknown as FastifyRequest;
    const mismatch = makeReply();
    await requireCsrf(mismatchReq, mismatch.reply);
    expect(mismatch.getStatus()).toBe(403);

    const validReq = {
      id: "req-6",
      actor: baseActor,
      headers: { "x-csrf-token": "csrf-secret-value-1234" },
    } as unknown as FastifyRequest;
    const valid = makeReply();
    await requireCsrf(validReq, valid.reply);
    expect(valid.getStatus()).toBe(200);
  });

  it("requireRole allows matching roles and rejects others", async () => {
    const guard = requireRole("operations", "admin");

    const memberReq = {
      id: "req-7",
      actor: {
        id: "acc-1",
        loginId: "user1",
        displayName: "User 1",
        role: "member",
        sessionId: "sess-1",
        csrfSecret: "x",
      },
    } as unknown as FastifyRequest;
    const memberRes = makeReply();
    await guard(memberReq, memberRes.reply);
    expect(memberRes.getStatus()).toBe(403);

    const opsReq = {
      id: "req-8",
      actor: {
        id: "acc-2",
        loginId: "ops1",
        displayName: "Ops 1",
        role: "operations",
        sessionId: "sess-2",
        csrfSecret: "x",
      },
    } as unknown as FastifyRequest;
    const opsRes = makeReply();
    await guard(opsReq, opsRes.reply);
    expect(opsRes.getStatus()).toBe(200);
  });
});

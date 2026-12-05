import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiFetch, setCsrfToken } from "./client";

describe("@auction/web — apiFetch client", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    setCsrfToken(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("attaches X-CSRF-Token on lowercase mutating methods and Idempotency-Key", async () => {
    setCsrfToken("csrf-123");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const res = await apiFetch<{ ok: boolean }>("/v1/auctions/1/bids", {
      method: "post",
      body: JSON.stringify({ amount: "100000" }),
      idempotencyKey: "idem-abc-1234",
    });

    expect(res).toEqual({ ok: true });
    const [, init] = fetchMock.mock.calls[0]!;
    const headers = init?.headers as Headers;
    expect(headers.get("X-CSRF-Token")).toBe("csrf-123");
    expect(headers.get("Idempotency-Key")).toBe("idem-abc-1234");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(init?.credentials).toBe("include");
  });

  it("handles non-JSON 502 error responses gracefully without crashing", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<html>502 Bad Gateway</html>", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "x-correlation-id": "corr-502" },
      }),
    );

    await expect(apiFetch("/v1/auctions")).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ApiClientError &&
        err.status === 502 &&
        err.payload.code === "TEMPORARY_FAILURE" &&
        err.payload.correlationId === "corr-502"
      );
    });
  });

  it("returns undefined on 204 No Content", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const res = await apiFetch<void>("/v1/sessions/current", { method: "DELETE" });
    expect(res).toBeUndefined();
  });
});

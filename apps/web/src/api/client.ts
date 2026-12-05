import type { ErrorResponse } from "@auction/contracts";

let csrfTokenMemory: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfTokenMemory = token;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly payload: ErrorResponse["error"],
  ) {
    super(payload.message);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const method = (options.method ?? "GET").toUpperCase();
  if (csrfTokenMemory && method !== "GET" && method !== "HEAD") {
    headers.set("X-CSRF-Token", csrfTokenMemory);
  }
  if (options.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const rawText = await res.text();
  let data: { error?: ErrorResponse["error"] } | null = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText) as { error?: ErrorResponse["error"] };
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const fallbackError: ErrorResponse["error"] = {
      code: "TEMPORARY_FAILURE",
      message: res.statusText || "Lỗi kết nối máy chủ.",
      correlationId: res.headers.get("x-correlation-id") ?? "unknown",
    };
    throw new ApiClientError(res.status, data?.error ?? fallbackError);
  }
  return (data ?? undefined) as T;
}

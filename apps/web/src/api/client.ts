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
  if (csrfTokenMemory && options.method && options.method !== "GET") {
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

  const data = await res.json();
  if (!res.ok) {
    throw new ApiClientError(res.status, data.error);
  }
  return data as T;
}

/** An API error with the server's `error` code, e.g. "wrong_credentials". */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public body: Record<string, unknown>,
  ) {
    super(code);
  }
}

/** Sent on window when the server says to slow down (429); SlowDown shows it. */
export const TOO_MANY_EVENT = "hb:too-many-requests";

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 429 && body.error === "too_many_requests") {
      const sec = Number(body.retryAfterSec) || 60;
      window.dispatchEvent(new CustomEvent(TOO_MANY_EVENT, { detail: sec }));
    }
    throw new ApiError(res.status, typeof body.error === "string" ? body.error : "error", body);
  }
  return body as T;
}

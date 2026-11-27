/**
 * The rush's HTTP and live-socket client: what a phone or the counter does,
 * from Node. Signs in with the same API the app uses; nothing is special-cased.
 */
import type { Live } from "@hungerbytes/core";

const REQUEST_TIMEOUT_MS = 20_000;

export class Api {
  constructor(
    readonly base: string,
    readonly cookie = "",
  ) {}

  static async login(base: string, username: string, password: string): Promise<Api> {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) throw new Error(`log in as ${username}: ${res.status} ${await res.text()}`);
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    return new Api(base, cookie);
  }

  async call<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }> {
    const res = await fetch(`${this.base}/api${path}`, {
      method,
      headers: {
        cookie: this.cookie,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      // A server that stops answering fails the rush instead of hanging it.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch((e: unknown) => {
      throw new Error(`${method} ${path}: the app did not answer (${(e as Error).message})`);
    });
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }
    return { status: res.status, body: parsed as T };
  }

  get = <T>(path: string) => this.call<T>("GET", path);
  post = <T>(path: string, body: unknown = {}) => this.call<T>("POST", path, body);
  put = <T>(path: string, body: unknown) => this.call<T>("PUT", path, body);
  del = <T>(path: string) => this.call<T>("DELETE", path);
}

/** A signed-in live socket that records every message with the time it arrived. */
export class LiveSocket {
  readonly messages: { at: number; m: Live }[] = [];
  private ws: WebSocket;
  private heartbeat: ReturnType<typeof setInterval>;
  private listeners: ((m: Live) => void)[] = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (e) => {
      const data = String(e.data);
      if (!data.startsWith("{")) return; // "pong"
      const m = JSON.parse(data) as Live;
      this.messages.push({ at: Date.now(), m });
      for (const l of this.listeners) l(m);
    });
    // Like the app: a ping every 25 s keeps the connection through proxies.
    this.heartbeat = setInterval(() => ws.readyState === 1 && ws.send("ping"), 25_000);
  }

  static open(api: Api): Promise<LiveSocket> {
    const url = `${api.base.replace(/^http/, "ws")}/api/live`;
    // Node's WebSocket (undici) takes headers, so the session cookie goes along.
    const ws = new WebSocket(url, { headers: { cookie: api.cookie } } as never);
    return new Promise((resolve, reject) => {
      const socket = new LiveSocket(ws);
      ws.addEventListener("open", () => resolve(socket), { once: true });
      ws.addEventListener("error", () => reject(new Error(`live socket to ${url} failed`)), {
        once: true,
      });
    });
  }

  onMessage(l: (m: Live) => void) {
    this.listeners.push(l);
  }

  close() {
    clearInterval(this.heartbeat);
    this.ws.close(1000);
  }
}

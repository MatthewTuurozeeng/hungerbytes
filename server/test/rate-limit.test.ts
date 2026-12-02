import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { SessionUser } from "../src/auth/session";
import type { AppEnv } from "../src/env";
import { rateLimit } from "../src/middleware/protect";

/** A limiter that allows `limit` calls per key, and records the keys it was asked about. */
function fakeLimiter(limit: number) {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  const limiter = {
    limit: async ({ key }: { key: string }) => {
      keys.push(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key)! <= limit };
    },
  };
  return { limiter: limiter as unknown as RateLimit, keys };
}

/** The middleware behind a stand-in for session(): `who` is the signed-in user, if any. */
function setup(who: SessionUser | null, rate: "on" | "off" = "on") {
  const login = fakeLimiter(2);
  const anon = fakeLimiter(2);
  const student = fakeLimiter(2);
  const app = new Hono<AppEnv>().basePath("/api");
  app.use("*", async (c, next) => {
    c.set("user", who);
    await next();
  });
  app.use("*", rateLimit());
  app.all("*", (c) => c.json({ ok: true }));
  const env = {
    RATE_LIMIT: rate,
    LOGIN_LIMIT: login.limiter,
    ANON_LIMIT: anon.limiter,
    STUDENT_LIMIT: student.limiter,
  } as unknown as Env;
  const send = (path: string, method = "GET", ip = "203.0.113.7") =>
    Promise.resolve(app.request(path, { method, headers: { "cf-connecting-ip": ip } }, env));
  return { send, login, anon, student };
}

const student = { id: "u_ama", role: "student" } as SessionUser;
const statuses = async (n: number, send: () => Response | Promise<Response>) => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push((await send()).status);
  return out;
};

describe("rate limits by role", () => {
  it("a student is counted as themselves, and told how long to wait", async () => {
    const t = setup(student);
    expect(await statuses(3, () => t.send("/api/menu/today"))).toEqual([200, 200, 429]);
    expect(t.student.keys).toEqual(["user:u_ama", "user:u_ama", "user:u_ama"]);

    const res = await t.send("/api/menu/today");
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(await res.json()).toEqual({ error: "too_many_requests", retryAfterSec: 60 });
  });

  it("students sharing campus Wi-Fi don't use up each other's limit", async () => {
    // Ama and Kofi on the same address, through the same limiter.
    let who: SessionUser = student;
    const t = setup(null);
    const app = new Hono<AppEnv>().basePath("/api");
    app.use("*", async (c, next) => {
      c.set("user", who);
      await next();
    });
    app.use("*", rateLimit());
    app.all("*", (c) => c.json({ ok: true }));
    const env = { RATE_LIMIT: "on", STUDENT_LIMIT: t.student.limiter } as unknown as Env;
    const send = () =>
      app.request("/api/orders", { headers: { "cf-connecting-ip": "198.51.100.1" } }, env);

    expect(await statuses(3, send)).toEqual([200, 200, 429]); // Ama is over her limit
    who = { id: "u_kofi", role: "student" } as SessionUser;
    expect((await send()).status).toBe(200); // Kofi is not
  });

  it.each(["counter", "kitchen", "admin"] as const)("%s staff are never limited", async (role) => {
    const t = setup({ id: `u_${role}`, role } as SessionUser);
    const all = await statuses(50, () => t.send("/api/kitchen/stock/egg", "POST"));
    expect(all.every((s) => s === 200)).toBe(true);
    expect([...t.login.keys, ...t.anon.keys, ...t.student.keys]).toEqual([]);
  });

  it("logins are limited per address, apart from other requests", async () => {
    const t = setup(null);
    expect(await statuses(3, () => t.send("/api/auth/login", "POST"))).toEqual([200, 200, 429]);
    expect(t.login.keys).toEqual(["ip:203.0.113.7", "ip:203.0.113.7", "ip:203.0.113.7"]);
    // Another address can still log in.
    expect((await t.send("/api/auth/login", "POST", "203.0.113.8")).status).toBe(200);
    // The login limit is separate from other requests from the same address.
    expect((await t.send("/api/auth/me")).status).toBe(200);
  });

  it("anything else from someone not signed in is limited per address", async () => {
    const t = setup(null);
    expect(await statuses(3, () => t.send("/api/health"))).toEqual([200, 200, 429]);
    expect(t.anon.keys[0]).toBe("ip:203.0.113.7");
  });

  it("can be turned off, for the automated tests only", async () => {
    const t = setup(student, "off");
    expect(await statuses(5, () => t.send("/api/menu/today"))).toEqual([200, 200, 200, 200, 200]);
  });
});

import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { sessionExpiry } from "../src/auth/session";
import app from "../src/index";
import { MAX_FAILURES } from "../src/routes/auth";
import { buildSeedSql } from "../seed/sql";

beforeAll(async () => {
  const statements = await buildSeedSql("2026-11-26");
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
});

const call = (path: string, init: RequestInit = {}, cookie?: string) =>
  app.request(
    `http://localhost/api${path}`,
    {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
        ...init.headers,
      },
    },
    env,
  );

async function login(username: string, password = "demo1234") {
  const res = await call("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  const setCookie = res.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0] ?? "";
  return { res, cookie, setCookie, body: (await res.json()) as Record<string, unknown> };
}

describe("POST /auth/login", () => {
  it("signs in each demo account with its role", async () => {
    for (const [username, role] of [
      ["ama", "student"],
      ["ben", "counter"],
      ["akos", "kitchen"],
      ["admin", "admin"],
    ]) {
      const { res, body } = await login(username!);
      expect(res.status).toBe(200);
      expect(body.user).toMatchObject({ username, role });
    }
  });

  it("sets an HttpOnly, SameSite=Lax session cookie", async () => {
    const { setCookie } = await login("kofi");
    expect(setCookie).toMatch(/^hb_session=[\w-]{43};/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\//);
  });

  it("accepts the student ID as well as the username, any case", async () => {
    expect((await login("51232026")).res.status).toBe(200);
    expect((await login("  AMA ")).res.status).toBe(200);
  });

  it("gives the same answer for a wrong password and an unknown user", async () => {
    const wrong = await login("esi", "nope");
    const unknown = await login("nobody", "nope");
    expect(wrong.res.status).toBe(401);
    expect(unknown.res.status).toBe(401);
    expect(wrong.body.error).toBe("wrong_credentials");
    expect(unknown.body.error).toBe("wrong_credentials");
  });

  it(`locks a username after ${MAX_FAILURES} wrong passwords, even for the right one`, async () => {
    for (let i = 1; i < MAX_FAILURES; i++) {
      const r = await login("akos", "wrong");
      expect(r.res.status).toBe(401);
      expect(r.body.attemptsLeft).toBe(MAX_FAILURES - i);
    }
    expect((await login("akos", "wrong")).res.status).toBe(429);
    const locked = await login("akos");
    expect(locked.res.status).toBe(429);
    expect(locked.body.error).toBe("too_many_attempts");
    // Other accounts are not affected.
    expect((await login("ben")).res.status).toBe(200);
    // Clean up so later tests can use akos.
    await env.DB.prepare("DELETE FROM login_attempts WHERE username = 'user:u_akos'").run();
  });

  it("a correct login clears earlier failures", async () => {
    await login("esi", "wrong");
    await login("esi", "wrong");
    await login("esi");
    const r = await login("esi", "wrong");
    expect(r.body.attemptsLeft).toBe(MAX_FAILURES - 1);
  });

  it("rejects a malformed body", async () => {
    const res = await call("/auth/login", { method: "POST", body: "not json" });
    expect(res.status).toBe(400);
  });
});

describe("GET /auth/me and logout", () => {
  it("returns the user for a valid cookie and 401 without one", async () => {
    const { cookie } = await login("ama");
    const me = await call("/auth/me", {}, cookie);
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { username: "ama", role: "student" } });
    expect((await call("/auth/me")).status).toBe(401);
    expect((await call("/auth/me", {}, "hb_session=made-up")).status).toBe(401);
  });

  it("logout ends the session on the server", async () => {
    const { cookie } = await login("kofi");
    const out = await call("/auth/logout", { method: "POST" }, cookie);
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toMatch(/hb_session=;/);
    expect((await call("/auth/me", {}, cookie)).status).toBe(401);
  });
});

describe("role checks on the server", () => {
  it("Ama's cookie on the counter charge API returns 403", async () => {
    const { cookie } = await login("ama");
    const res = await call("/counter/orders/x/charge", { method: "POST" }, cookie);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
  });

  it("no cookie returns 401 on every staff area", async () => {
    for (const p of ["/counter/x", "/kitchen/stock", "/admin/settings"]) {
      expect((await call(p)).status).toBe(401);
    }
  });

  it("each staff role reaches only its own area", async () => {
    const areas = { counter: "/counter/x", kitchen: "/kitchen/x", admin: "/admin/x" } as const;
    for (const [username, role] of [
      ["ben", "counter"],
      ["akos", "kitchen"],
      ["admin", "admin"],
    ] as const) {
      const { cookie } = await login(username);
      for (const [area, path] of Object.entries(areas)) {
        const status = (await call(path, {}, cookie)).status;
        // Own area: passes the guard (404 until the route exists). Others: 403.
        expect(status, `${username} → ${path}`).toBe(area === role ? 404 : 403);
      }
    }
  });
});

describe("sessionExpiry", () => {
  const now = new Date("2026-11-26T12:30:00Z");
  it("students: 30 days", () => {
    expect(sessionExpiry("student", now).toISOString()).toBe("2026-12-26T12:30:00.000Z");
  });
  it("staff: the next midnight in Accra", () => {
    for (const role of ["counter", "kitchen", "admin"] as const) {
      expect(sessionExpiry(role, now).toISOString()).toBe("2026-11-27T00:00:00.000Z");
    }
  });
});

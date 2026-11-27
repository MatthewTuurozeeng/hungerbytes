import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { call, cookieFor, seed } from "./helpers";

/** The protections added in the security review. */
beforeAll(seed);

const json = (cookie: string, body: unknown, origin?: string) => ({
  method: "POST",
  headers: {
    cookie,
    "content-type": "application/json",
    ...(origin ? { origin } : {}),
  },
  body: JSON.stringify(body),
});

describe("every API answer", () => {
  it("can't be framed, sniffed or run as a page", async () => {
    const res = await call("/menu/today", { headers: { cookie: await cookieFor("ama") } });
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });

  it("never says which server or framework answered, and errors show no internals", async () => {
    const res = await call("/nowhere");
    expect(res.headers.get("x-powered-by")).toBeNull();
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("only the app's own pages can change things", () => {
  it("a request from another site is refused, even with the student's cookie", async () => {
    const cookie = await cookieFor("ama");
    const evil = await call("/orders", json(cookie, { itemIds: ["egg"] }, "https://evil.example"));
    expect(evil.status).toBe(403);
    expect(await evil.json()).toEqual({ error: "bad_origin" });
    // A sandboxed frame or a file sends "null".
    expect((await call("/orders", json(cookie, { itemIds: ["egg"] }, "null"))).status).toBe(403);
    // A look-alike host is another site too.
    expect(
      (await call("/orders", json(cookie, { itemIds: ["egg"] }, "http://localhost.evil.example")))
        .status,
    ).toBe(403);
    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>();
    expect(rows?.n).toBe(0);
  });

  it("the app's own page works", async () => {
    const res = await call(
      "/orders",
      json(await cookieFor("ama"), { itemIds: ["egg"] }, "http://localhost"),
    );
    expect(res.status).toBe(201);
  });

  it("another site can't open the live socket", async () => {
    const res = await call("/live", {
      headers: {
        Upgrade: "websocket",
        cookie: await cookieFor("ama"),
        origin: "https://evil.example",
      },
    });
    expect(res.status).toBe(403);
  });

  it("another site can't log someone in or out either", async () => {
    const res = await call(
      "/auth/login",
      json("", { username: "ama", password: "demo1234" }, "https://evil.example"),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

describe("request size", () => {
  it("a huge body is refused before it is read", async () => {
    const res = await call(
      "/auth/login",
      json("", { username: "ama", password: "x".repeat(100 * 1024) }),
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "too_large" });
  });

  it("a dish photo can still be up to the photo limit", async () => {
    const photo = new Uint8Array(500 * 1024).fill(7);
    photo.set([0xff, 0xd8, 0xff, 0xe0]);
    const res = await call("/kitchen/menu/jollof/photo", {
      method: "PUT",
      headers: { cookie: await cookieFor("akos"), "content-type": "image/jpeg" },
      body: photo,
    });
    expect(res.status).toBe(200);
  });
});

describe("login lock", () => {
  it("the student ID and the username share the same 5 tries", async () => {
    const wrong = (login: string) =>
      call("/auth/login", json("", { username: login, password: "not-it" }));
    // Kofi's student ID, then his username, alternately.
    const statuses: number[] = [];
    for (const login of ["51242026", "kofi", "51242026", "kofi", "51242026", "kofi"]) {
      statuses.push((await wrong(login)).status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 429, 429]);
    // Even the right password waits now.
    const right = await call("/auth/login", json("", { username: "kofi", password: "demo1234" }));
    expect(right.status).toBe(429);
  });
});

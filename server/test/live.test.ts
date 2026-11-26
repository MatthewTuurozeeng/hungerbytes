import type { Live } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import app from "../src/index";
import { buildSeedSql } from "../seed/sql";

beforeAll(async () => {
  const today = new Date().toISOString().slice(0, 10);
  const statements = await buildSeedSql(today);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
});

const call = (path: string, init: RequestInit = {}) =>
  app.request(`http://localhost/api${path}`, init, env);

async function cookieFor(username: string) {
  const res = await call("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password: "demo1234" }),
  });
  return (res.headers.get("set-cookie") ?? "").split(";")[0]!;
}

/** Open a live socket as a user and collect what it receives. */
async function connect(username: string) {
  const res = await call("/live", {
    headers: { Upgrade: "websocket", cookie: await cookieFor(username) },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket!;
  const received: Live[] = [];
  const raw: string[] = [];
  const waiters: (() => void)[] = [];
  ws.addEventListener("message", (e) => {
    const data = String(e.data);
    raw.push(data);
    if (data.startsWith("{")) received.push(JSON.parse(data) as Live);
    waiters.splice(0).forEach((w) => w());
  });
  ws.accept();
  const next = (pred: (m: Live) => boolean) =>
    new Promise<Live>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${username}: timed out`)), 2000);
      const check = () => {
        const m = received.find(pred);
        if (m) {
          clearTimeout(timer);
          resolve(m);
        } else waiters.push(check);
      };
      check();
    });
  return { ws, received, raw, next };
}

describe("GET /api/live", () => {
  it("needs a session", async () => {
    const res = await call("/live", { headers: { Upgrade: "websocket" } });
    expect(res.status).toBe(401);
  });

  it("needs a WebSocket upgrade", async () => {
    const res = await call("/live", { headers: { cookie: await cookieFor("ama") } });
    expect(res.status).toBe(426);
  });

  it("sends today's stock as soon as it connects", async () => {
    const ama = await connect("ama");
    const m = await ama.next((m) => m.t === "stock");
    expect(m).toMatchObject({ t: "stock" });
    if (m.t === "stock") {
      expect(m.items).toHaveLength(6);
      expect(m.items[0]).toEqual({ id: "jollof", left: 30, soldOut: false });
    }
    ama.ws.close();
  });

  it("answers heartbeats", async () => {
    const ben = await connect("ben");
    ben.ws.send("ping");
    await expect.poll(() => ben.raw.includes("pong"), { timeout: 2000 }).toBe(true);
    ben.ws.close();
  });

  it("ignores identity headers sent by the client", async () => {
    const res = await call("/live", {
      headers: {
        Upgrade: "websocket",
        cookie: await cookieFor("ama"),
        "x-hb-role": "admin",
        "x-hb-user": "u_admin",
      },
    });
    res.webSocket!.accept();
    const conns = await getHallmark(env).connections();
    expect(conns.admin).toBe(0);
    expect(conns.student).toBeGreaterThan(0);
    res.webSocket!.close();
  });
});

describe("broadcast and sendToUser", () => {
  it("a test notice reaches two signed-in users", async () => {
    const ama = await connect("ama");
    const ben = await connect("ben");
    const res = await call("/admin/live/notice", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor("admin") },
      body: JSON.stringify({ text: "Hello Hallmark" }),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { sent: number }).sent).toBeGreaterThanOrEqual(2);
    expect(await ama.next((m) => m.t === "notice")).toEqual({
      t: "notice",
      text: "Hello Hallmark",
    });
    expect(await ben.next((m) => m.t === "notice")).toEqual({
      t: "notice",
      text: "Hello Hallmark",
    });
    ama.ws.close();
    ben.ws.close();
  });

  it("only admins can send a notice", async () => {
    const res = await call("/admin/live/notice", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor("ben") },
      body: JSON.stringify({ text: "x" }),
    });
    expect(res.status).toBe(403);
  });

  it("broadcast by role reaches only that role", async () => {
    const kofi = await connect("kofi");
    const akos = await connect("akos");
    await getHallmark(env).broadcast(["kitchen"], { t: "counter", waiting: 4, called: 2 });
    expect(await akos.next((m) => m.t === "counter")).toEqual({
      t: "counter",
      waiting: 4,
      called: 2,
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(kofi.received.some((m) => m.t === "counter")).toBe(false);
    kofi.ws.close();
    akos.ws.close();
  });

  it("sendToUser reaches every tab of that user and nobody else", async () => {
    const esiPhone = await connect("esi");
    const esiLaptop = await connect("esi");
    const ama = await connect("ama");
    const sent = await getHallmark(env).sendToUser("u_esi", { t: "notice", text: "for Esi" });
    expect(sent).toBe(2);
    await esiPhone.next((m) => m.t === "notice");
    await esiLaptop.next((m) => m.t === "notice");
    await new Promise((r) => setTimeout(r, 100));
    expect(ama.received.some((m) => m.t === "notice" && m.text === "for Esi")).toBe(false);
    for (const s of [esiPhone, esiLaptop, ama]) s.ws.close();
  });
});

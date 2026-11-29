import type { Live } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import app from "../src/index";
import { buildSeedSql } from "../seed/sql";

export const today = () => new Date().toISOString().slice(0, 10);

export async function seed() {
  const statements = await buildSeedSql(today());
  // Different balances, so the tests have someone who can and can't afford things.
  statements.push(
    "UPDATE meal_plan_accounts SET balance_pesewas = 3000 WHERE user_id = 'u_ama'",
    "UPDATE meal_plan_accounts SET balance_pesewas = 1500 WHERE user_id = 'u_kofi'",
  );
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
}

export const call = (path: string, init: RequestInit = {}) =>
  app.request(`http://localhost/api${path}`, init, env);

export async function cookieFor(username: string) {
  const res = await call("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password: "demo1234" }),
  });
  return (res.headers.get("set-cookie") ?? "").split(";")[0]!;
}

/** Open a live socket as a user and collect what it receives. */
export async function connect(username: string) {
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

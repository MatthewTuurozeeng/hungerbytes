import type { MenuToday } from "@hungerbytes/core";
import { beforeAll, describe, expect, it } from "vitest";
import { call, cookieFor, seed } from "./helpers";

/**
 * F15: Hallmark never crashes on bad input. Every route, as the role allowed
 * to use it, gets junk: no body, broken JSON, wrong types, huge values, odd
 * IDs. Each answer is a 4xx with an error code the app can turn into a
 * friendly message, never a 500, and Hallmark keeps working afterwards.
 */
beforeAll(seed);

const BODIES: (string | undefined)[] = [
  undefined,
  "",
  "{",
  "null",
  "[]",
  "42",
  '"text"',
  JSON.stringify({ itemIds: "jollof" }),
  JSON.stringify({ itemIds: [1, 2, 3] }),
  JSON.stringify({ itemIds: Array(500).fill("jollof") }),
  JSON.stringify({ itemIds: ["x".repeat(10_000)] }),
  JSON.stringify({ action: "set", count: -5 }),
  JSON.stringify({ action: "add", amount: 1e12 }),
  JSON.stringify({ items: [{ itemId: "jollof", qty: 1.5 }], paymentMethod: "cash" }),
  JSON.stringify({ removeItemIds: [null], payDifference: "gold" }),
  JSON.stringify({ queueTriggerMinutes: "5" }),
  JSON.stringify({ pricePesewas: -1, active: "yes" }),
  JSON.stringify({ text: "" }),
  JSON.stringify({ endpoint: "javascript:alert(1)", keys: {} }),
  JSON.stringify({ username: { $ne: "" }, password: [] }),
  JSON.stringify({ __proto__: { admin: true } }),
];

const ODD_IDS = ["x".repeat(500), "%00", "..%2F..%2Fetc", "'; DROP TABLE orders; --", "🍛"];

type Route = [method: string, path: string, role: string | null];
const routes = (id: string): Route[] => [
  ["POST", "/auth/login", null],
  ["POST", "/auth/logout", "ama"],
  ["POST", "/auth/password", "ama"],
  ["POST", "/admin/people", "admin"],
  ["PATCH", `/admin/people/${id}`, "admin"],
  ["POST", `/admin/people/${id}/password`, "admin"],
  ["POST", `/admin/people/${id}/topup`, "admin"],
  ["POST", "/orders", "esi"],
  ["PATCH", "/orders/current", "esi"],
  ["DELETE", "/orders/current", "kofi"],
  ["PUT", `/me/favourites/${id}`, "ama"],
  ["DELETE", `/me/favourites/${id}`, "ama"],
  ["POST", "/push/subscribe", "ama"],
  ["DELETE", "/push/subscribe", "ama"],
  ["GET", `/counter/orders/by-pin/${id}`, "ben"],
  ["GET", `/counter/orders/search?name=${id}`, "ben"],
  ["POST", `/counter/orders/${id}/charge`, "ben"],
  ["POST", `/counter/orders/${id}/printed`, "ben"],
  ["POST", `/counter/orders/${id}/reprint`, "ben"],
  ["POST", `/counter/orders/${id}/cancel`, "ben"],
  ["POST", `/counter/orders/${id}/refund`, "ben"],
  ["POST", "/counter/walkup", "ben"],
  ["POST", `/kitchen/stock/${id}`, "akos"],
  ["POST", "/kitchen/menu", "akos"],
  ["PUT", `/kitchen/menu/${id}/photo`, "akos"],
  ["PUT", "/admin/settings", "admin"],
  ["POST", "/admin/menu", "admin"],
  ["PATCH", `/admin/menu/${id}`, "admin"],
  ["PUT", `/admin/menu/${id}/photo`, "admin"],
  ["GET", `/admin/timing-log.csv?date=${id}`, "admin"],
  ["POST", "/admin/live/notice", "admin"],
  ["GET", `/images/menu/${id}?v=${id}`, null],
];

describe("bad input never crashes the server or Hallmark", () => {
  it("every route answers junk with a 4xx and an error code", async () => {
    const cookies = new Map<string, string>();
    for (const u of ["ama", "esi", "kofi", "ben", "akos", "admin"])
      cookies.set(u, await cookieFor(u));

    const crashes: string[] = [];
    let sent = 0;
    for (const id of ["jollof", ...ODD_IDS.map(encodeURIComponent)]) {
      for (const [method, path, role] of routes(id)) {
        for (const body of method === "GET" ? [undefined] : BODIES) {
          const res = await call(path, {
            method,
            headers: {
              ...(role ? { cookie: cookies.get(role)! } : {}),
              ...(body !== undefined ? { "content-type": "application/json" } : {}),
            },
            body,
          });
          sent++;
          if (res.status >= 500) {
            crashes.push(
              `${method} ${path.slice(0, 60)} ${String(body).slice(0, 40)} → ${res.status}`,
            );
          } else if (res.status >= 400 && !path.startsWith("/images")) {
            const json = (await res.json().catch(() => null)) as { error?: unknown } | null;
            if (typeof json?.error !== "string") crashes.push(`${method} ${path}: no error code`);
          }
        }
      }
    }
    expect(crashes).toEqual([]);
    expect(sent).toBeGreaterThan(2000);
  }, 120_000);

  it("Hallmark still serves the menu and takes an order afterwards", async () => {
    const cookie = await cookieFor("ama");
    const menu = await call("/menu/today", { headers: { cookie } });
    expect(menu.status).toBe(200);
    expect(((await menu.json()) as MenuToday).items.length).toBeGreaterThan(0);
    const order = await call("/orders", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ itemIds: ["egg"] }),
    });
    expect(order.status).toBe(201);
  });
});

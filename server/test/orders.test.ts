import { isConfusingPin, type CurrentOrder, type MenuToday } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { call, connect, cookieFor, seed, today } from "./helpers";

beforeAll(seed);

const post = async (username: string, itemIds: unknown) =>
  call("/orders", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: JSON.stringify({ itemIds }),
  });

const left = async (id: string) => {
  const res = await call("/menu/today", { headers: { cookie: await cookieFor("ama") } });
  return ((await res.json()) as MenuToday).items.find((i) => i.id === id)!.left;
};

describe("POST /api/orders", () => {
  it("confirms Ama's order: PIN, ticket, come now, portions taken", async () => {
    const live = await connect("ama");
    const res = await post("ama", ["jollof", "chicken"]);
    expect(res.status).toBe(201);
    const { order } = (await res.json()) as { order: CurrentOrder };

    expect(order.pin).toMatch(/^\d{5}$/);
    expect(isConfusingPin(order.pin)).toBe(false);
    expect(order).toMatchObject({
      ticket: 1,
      status: "CALLED", // nobody ahead, so no virtual queue
      totalPesewas: 3000,
      ahead: 0,
      waitSec: 0,
      items: [
        { itemId: "jollof", name: "Jollof rice", pricePesewas: 1500 },
        { itemId: "chicken", name: "Chicken thigh", pricePesewas: 1500 },
      ],
    });
    expect(order.calledAt).toBe(order.confirmedAt);
    // Held 15 min after the call, which is earlier than 45 min after confirming.
    expect(Date.parse(order.deadline) - Date.parse(order.confirmedAt)).toBe(15 * 60_000);

    expect(await left("jollof")).toBe(29);
    expect(await left("chicken")).toBe(29);

    const row = await env.DB.prepare(
      "SELECT status, pin, total_pesewas AS total, user_id AS user FROM orders WHERE id = ?",
    )
      .bind(order.id)
      .first();
    expect(row).toEqual({ status: "CALLED", pin: order.pin, total: 3000, user: "u_ama" });

    expect(await live.next((m) => m.t === "order")).toEqual({
      t: "order",
      status: "CALLED",
      ahead: 0,
      waitSec: 0,
      deadline: order.deadline,
      items: order.items,
      totalPesewas: 3000,
    });
    await live.next(
      (m) => m.t === "stock" && m.items.some((i) => i.id === "chicken" && i.left === 29),
    );
    live.ws.close();
  });

  it("GET /orders/current returns it, and a second order is refused", async () => {
    const cookie = await cookieFor("ama");
    const res = await call("/orders/current", { headers: { cookie } });
    expect(res.status).toBe(200);
    const { order } = (await res.json()) as { order: CurrentOrder };
    expect(order.ticket).toBe(1);

    const again = await post("ama", ["egg"]);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "has_open_order" });
  });

  it("refuses an order the balance cannot cover", async () => {
    const res = await post("kofi", ["fufu"]); // GH₵ 20.00 with GH₵ 15.00
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "not_enough_balance", balancePesewas: 1500 });
    expect(await left("fufu")).toBe(30);
  });

  it("two students, last chicken: exactly one gets it", async () => {
    const akos = await cookieFor("akos");
    await call("/kitchen/stock/chicken", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: akos },
      body: JSON.stringify({ action: "set", count: 1 }),
    });

    const [esi, kofi] = await Promise.all([post("esi", ["chicken"]), post("kofi", ["chicken"])]);
    const statuses = [esi.status, kofi.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = esi.status === 409 ? esi : kofi;
    expect(await loser.json()).toMatchObject({ error: "sold_out", itemId: "chicken" });
    expect(await left("chicken")).toBe(0);
  });

  it("rejects bad orders", async () => {
    expect((await post("ama", [])).status).toBe(400);
    expect((await post("ama", ["egg", "egg"])).status).toBe(400);
    const unknown = await post("esi", ["pizza"]);
    // Esi may hold an order from the race; either way pizza is never accepted.
    expect([400, 409]).toContain(unknown.status);
  });

  it("is for students only", async () => {
    expect((await post("ben", ["egg"])).status).toBe(403);
    expect((await call("/orders/current")).status).toBe(401);
    expect(
      (await call("/orders/current", { headers: { cookie: await cookieFor("akos") } })).status,
    ).toBe(403);
  });

  it("no open order → 404", async () => {
    // Whoever lost the chicken race has no order.
    const esi = await call("/orders/current", { headers: { cookie: await cookieFor("esi") } });
    const kofi = await call("/orders/current", { headers: { cookie: await cookieFor("kofi") } });
    expect([esi.status, kofi.status].sort()).toEqual([200, 404]);
  });
});

describe("start status", () => {
  it("joins the virtual queue when the wait is over the trigger", async () => {
    // A new student, and a trigger of 0 min so any wait at all means WAITING…
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (id, username, display_name, role, password_hash, salt) VALUES ('u_yaw', 'yaw', 'Yaw', 'student', 'x', 'x')",
      ),
      env.DB.prepare(
        "INSERT INTO meal_plan_accounts (user_id, balance_pesewas) VALUES ('u_yaw', 5000)",
      ),
      env.DB.prepare("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'"),
      // …and "come now" only at 1 ahead, so 2 ahead stays WAITING.
      env.DB.prepare("UPDATE settings SET value = '1' WHERE key = 'callAtPeopleLeft'"),
    ]);
    const fresh = env.HALLMARK.get(env.HALLMARK.newUniqueId());
    const result = await fresh.confirmOrder("u_yaw", [{ itemId: "egg", qty: 1 }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Ama and the race winner are ahead.
    expect(result.order).toMatchObject({ status: "WAITING", ahead: 2, waitSec: 60, ticket: 3 });
    expect(result.order.calledAt).toBeNull();
    expect(Date.parse(result.order.deadline) - Date.parse(result.order.confirmedAt)).toBe(
      45 * 60_000,
    );
    const pins = await env.DB.prepare("SELECT pin FROM orders WHERE date = ?").bind(today()).all();
    expect(new Set(pins.results.map((r) => r.pin)).size).toBe(pins.results.length);
  });
});

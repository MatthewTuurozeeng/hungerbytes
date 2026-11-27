import type { ChargeReceipt } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, connect, cookieFor, seed } from "./helpers";

beforeAll(seed);

const hallmark = () => getHallmark(env);
const left = async (id: string) => (await hallmark().snapshot()).stock.find((s) => s.id === id)!;

const walkup = async (body: unknown, username = "ben") =>
  call("/counter/walkup", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: JSON.stringify(body),
  });

describe("walk-up orders (C4)", () => {
  it("takes stock from the same counts, is paid at once, and prints like any order", async () => {
    const kitchen = await connect("akos");
    const jollof = (await left("jollof")).left;
    const water = (await left("water_small")).left;

    const res = await walkup({
      items: [
        { itemId: "jollof", qty: 2 },
        { itemId: "water_small", qty: 1 },
      ],
      paymentMethod: "cash",
    });
    expect(res.status).toBe(201);
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      paymentMethod: "cash",
      totalPesewas: 2 * 1500 + 200,
      mealPlanPesewas: 0,
      items: [
        { itemId: "jollof", name: "Jollof rice", qty: 2, pricePesewas: 1500 },
        { itemId: "water_small", qty: 1, pricePesewas: 200 },
      ],
    });

    // K1 counts go down, live.
    expect((await left("jollof")).left).toBe(jollof - 2);
    expect((await left("water_small")).left).toBe(water - 1);
    await kitchen.next(
      (m) => m.t === "stock" && m.items.some((i) => i.id === "jollof" && i.left === jollof - 2),
    );

    const order = await env.DB.prepare(
      "SELECT status, user_id, payment_method, total_pesewas, paid_at FROM orders WHERE id = ?",
    )
      .bind(receipt.orderId)
      .first();
    expect(order).toMatchObject({
      status: "PAID",
      user_id: null,
      payment_method: "cash",
      total_pesewas: 3200,
    });
    const lines = await env.DB.prepare(
      "SELECT item_id, qty FROM order_items WHERE order_id = ? ORDER BY item_id",
    )
      .bind(receipt.orderId)
      .all();
    expect(lines.results).toEqual([
      { item_id: "jollof", qty: 2 },
      { item_id: "water_small", qty: 1 },
    ]);

    // Not in the virtual queue.
    expect((await hallmark().snapshot()).openOrders).toEqual([]);

    // Logged: charged, then printed.
    const cookie = await cookieFor("ben");
    const printed = await call(`/counter/orders/${receipt.orderId}/printed`, {
      method: "POST",
      headers: { cookie },
    });
    expect(printed.status).toBe(200);
    const log = await env.DB.prepare(
      "SELECT event, counter_user_id AS who FROM timing_log WHERE order_id = ? ORDER BY id",
    )
      .bind(receipt.orderId)
      .all();
    expect(log.results).toEqual([
      { event: "charged", who: "u_ben" },
      { event: "printed", who: "u_ben" },
    ]);
  });

  it("refuses more portions than are left, and takes nothing", async () => {
    await hallmark().kitchenAction("egg", { action: "set", count: 1 });
    const res = await walkup({
      items: [
        { itemId: "jollof", qty: 1 },
        { itemId: "egg", qty: 2 },
      ],
      paymentMethod: "momo",
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "sold_out", itemId: "egg", left: 1 });
    expect((await left("egg")).left).toBe(1);

    await hallmark().kitchenAction("egg", { action: "soldOut" });
    const sold = await walkup({ items: [{ itemId: "egg", qty: 1 }], paymentMethod: "momo" });
    expect(await sold.json()).toEqual({ error: "sold_out", itemId: "egg", left: 0 });
  });

  it("mobile money; a dish listed twice is one line", async () => {
    const res = await walkup({
      items: [
        { itemId: "coke", qty: 1 },
        { itemId: "coke", qty: 2 },
      ],
      paymentMethod: "momo",
    });
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      paymentMethod: "momo",
      totalPesewas: 3 * 800,
      items: [{ itemId: "coke", qty: 3 }],
    });
  });

  it("counter staff only; bad bodies are refused", async () => {
    const ok = { items: [{ itemId: "coke", qty: 1 }], paymentMethod: "cash" };
    expect((await walkup(ok, "ama")).status).toBe(403);
    expect((await walkup({ ...ok, paymentMethod: "meal_plan" })).status).toBe(400);
    expect((await walkup({ ...ok, items: [] })).status).toBe(400);
    expect((await walkup({ ...ok, items: [{ itemId: "coke", qty: 0 }] })).status).toBe(400);
    expect((await walkup({ ...ok, items: [{ itemId: "caviar", qty: 1 }] })).status).toBe(400);
  });
});

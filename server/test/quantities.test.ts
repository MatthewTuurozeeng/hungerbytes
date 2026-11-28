import type { ChargeReceipt, CounterOrder, CurrentOrder } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, cookieFor, seed } from "./helpers";

/** Quantities: two balls of fufu, three bottles of water, two chicken thighs. */

const req = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const left = async (id: string) =>
  (await getHallmark(env).snapshot()).stock.find((s) => s.id === id)!.left;
const lines = async (orderId: string) =>
  (
    await env.DB.prepare(
      "SELECT item_id, qty, price_pesewas FROM order_items WHERE order_id = ? ORDER BY item_id",
    )
      .bind(orderId)
      .all()
  ).results;

const order = async (username: string, items: { itemId: string; qty: number }[]) => {
  const res = await req(username, "POST", "/orders", { items });
  return { res, body: (await res.json()) as { order: CurrentOrder; error?: string } };
};

// Each test starts from a fresh day: the database and Hallmark's state.
beforeEach(async () => {
  await seed();
  await env.DB.batch(
    [
      "DELETE FROM timing_log",
      "DELETE FROM meal_plan_charges",
      "DELETE FROM order_items",
      "DELETE FROM orders",
      `UPDATE daily_stock SET sold_out = 0, portions_left =
         (SELECT starting_portions FROM menu_items WHERE menu_items.id = daily_stock.item_id)`,
      `UPDATE meal_plan_accounts SET balance_pesewas = CASE user_id
         WHEN 'u_ama' THEN 3000 WHEN 'u_kofi' THEN 1500 WHEN 'u_esi' THEN 11000
         ELSE balance_pesewas END`,
    ].map((q) => env.DB.prepare(q)),
  );
  await getHallmark(env).reload();
});

describe("ordering with quantities", () => {
  it("takes one portion per unit and charges qty × price", async () => {
    const chicken = await left("chicken");
    const water = await left("water_small");
    // Esi: 2 × chicken thigh (GH₵ 15) + 3 × water (GH₵ 2) = GH₵ 36.00
    const { res, body } = await order("esi", [
      { itemId: "chicken", qty: 2 },
      { itemId: "water_small", qty: 3 },
    ]);
    expect(res.status).toBe(201);
    expect(body.order.totalPesewas).toBe(3600);
    expect(body.order.items).toEqual([
      { itemId: "chicken", name: "Chicken thigh", pricePesewas: 1500, qty: 2 },
      { itemId: "water_small", name: "Water 0.5 L", pricePesewas: 200, qty: 3 },
    ]);
    expect(await left("chicken")).toBe(chicken - 2);
    expect(await left("water_small")).toBe(water - 3);
    expect(await lines(body.order.id)).toEqual([
      { item_id: "chicken", qty: 2, price_pesewas: 1500 },
      { item_id: "water_small", qty: 3, price_pesewas: 200 },
    ]);
  });

  it("the balance counts every portion", async () => {
    // Ama has GH₵ 30.00; 3 × jollof is GH₵ 45.00.
    const { res, body } = await order("ama", [{ itemId: "jollof", qty: 3 }]);
    expect(res.status).toBe(409);
    expect(body.error).toBe("not_enough_balance");
  });

  it("refuses more than are left, and takes nothing", async () => {
    await req("akos", "POST", "/kitchen/stock/egg", { action: "set", count: 2 });
    const { res, body } = await order("esi", [
      { itemId: "jollof", qty: 1 },
      { itemId: "egg", qty: 3 },
    ]);
    expect(res.status).toBe(409);
    expect(body).toMatchObject({ error: "sold_out", itemId: "egg" });
    expect(await left("egg")).toBe(2);
    expect((await order("esi", [{ itemId: "egg", qty: 2 }])).res.status).toBe(201);
    expect(await left("egg")).toBe(0);
  });

  it("refuses bad quantities and a repeated line", async () => {
    for (const items of [
      [{ itemId: "egg", qty: 0 }],
      [{ itemId: "egg", qty: 11 }],
      [{ itemId: "egg", qty: 1.5 }],
      [
        { itemId: "egg", qty: 1 },
        { itemId: "egg", qty: 1 },
      ],
    ]) {
      expect((await order("esi", items)).res.status).toBe(400);
    }
  });

  it("still reads the older itemIds list, one portion each", async () => {
    const res = await req("kofi", "POST", "/orders", { itemIds: ["egg", "coke"] });
    expect(res.status).toBe(201);
    const { order: o } = (await res.json()) as { order: CurrentOrder };
    expect(o.items.map((i) => [i.itemId, i.qty])).toEqual([
      ["egg", 1],
      ["coke", 1],
    ]);
  });
});

describe("changing quantities", () => {
  it("S6: 1 → 3 fufu takes two more; 3 → 1 water gives two back", async () => {
    const { body } = await order("esi", [
      { itemId: "fufu", qty: 1 },
      { itemId: "water_small", qty: 3 },
    ]);
    const fufu = await left("fufu");
    const water = await left("water_small");
    const res = await req("esi", "PATCH", "/orders/current", {
      items: [
        { itemId: "fufu", qty: 3 },
        { itemId: "water_small", qty: 1 },
      ],
    });
    expect(res.status).toBe(200);
    expect(await left("fufu")).toBe(fufu - 2);
    expect(await left("water_small")).toBe(water + 2);
    const { order: o } = (await res.json()) as { order: CurrentOrder };
    expect(o.pin).toBe(body.order.pin);
    expect(o.totalPesewas).toBe(3 * 2000 + 200);
  });

  it("the counter can add a second chicken thigh; the charge and coupon say ×2", async () => {
    const { body } = await order("esi", [{ itemId: "chicken", qty: 1 }]);
    const chicken = await left("chicken");
    const edit = await req("ben", "PUT", `/counter/orders/${body.order.id}/items`, {
      items: [{ itemId: "chicken", qty: 2 }],
    });
    expect(edit.status).toBe(200);
    const { order: c } = (await edit.json()) as { order: CounterOrder };
    expect(c.items).toEqual([
      { itemId: "chicken", name: "Chicken thigh", pricePesewas: 1500, qty: 2 },
    ]);
    expect(await left("chicken")).toBe(chicken - 1);

    const charge = await req("ben", "POST", `/counter/orders/${body.order.id}/charge`, {});
    const { receipt } = (await charge.json()) as { receipt: ChargeReceipt };
    expect(receipt.totalPesewas).toBe(3000);
    expect(receipt.items[0]).toMatchObject({ itemId: "chicken", qty: 2 });
  });

  it("cancel, and Remove at the counter, give back every portion of the line", async () => {
    const water = await left("water_small");
    await order("esi", [{ itemId: "water_small", qty: 4 }]);
    expect((await req("esi", "DELETE", "/orders/current")).status).toBe(200);
    expect(await left("water_small")).toBe(water);

    const { body } = await order("esi", [
      { itemId: "jollof", qty: 1 },
      { itemId: "water_small", qty: 4 },
    ]);
    expect(await left("water_small")).toBe(water - 4);
    const charge = await req("ben", "POST", `/counter/orders/${body.order.id}/charge`, {
      removeItemIds: ["water_small"],
    });
    expect(charge.status).toBe(200);
    expect(await left("water_small")).toBe(water);
  });
});

import type { CurrentOrder, KitchenItem } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, connect, cookieFor, seed, today } from "./helpers";

beforeAll(seed);

const send = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const confirm = async (username: string, itemIds: string[]) => {
  const res = await send(username, "POST", "/orders", { itemIds });
  expect(res.status).toBe(201);
  return ((await res.json()) as { order: CurrentOrder }).order;
};

const edit = (username: string, itemIds: unknown) =>
  send(username, "PATCH", "/orders/current", { itemIds });

/** Portions left, as the kitchen sees them on K1. */
const k1 = async (id: string) => {
  const res = await call("/kitchen/stock", { headers: { cookie: await cookieFor("akos") } });
  return ((await res.json()) as { items: KitchenItem[] }).items.find((i) => i.id === id)!.left;
};

describe("PATCH /api/orders/current", () => {
  it("Ama swaps chicken for fufu: same PIN, ticket and place; chicken +1, fufu −1", async () => {
    // Kofi orders first, so Ama has someone ahead of her.
    await confirm("kofi", ["egg"]);
    const before = await confirm("ama", ["chicken", "egg"]);
    expect(await k1("chicken")).toBe(29);
    expect(await k1("fufu")).toBe(30);

    const live = await connect("ama");
    const res = await edit("ama", ["fufu", "egg"]);
    expect(res.status).toBe(200);
    const { order: after } = (await res.json()) as { order: CurrentOrder };

    expect(after.pin).toBe(before.pin);
    expect(after.ticket).toBe(before.ticket);
    expect(after.ahead).toBe(before.ahead);
    expect(after.ahead).toBe(1);
    expect(after.confirmedAt).toBe(before.confirmedAt);
    expect(after.items.map((i) => i.itemId)).toEqual(["fufu", "egg"]);
    expect(after.totalPesewas).toBe(2500);

    expect(await k1("chicken")).toBe(30);
    expect(await k1("fufu")).toBe(29);
    expect(await k1("egg")).toBe(28); // Kofi's and Ama's, untouched by the edit

    const items = await env.DB.prepare(
      "SELECT item_id AS id FROM order_items WHERE order_id = ? ORDER BY item_id",
    )
      .bind(after.id)
      .all();
    expect(items.results.map((r) => r.id)).toEqual(["egg", "fufu"]);
    const row = await env.DB.prepare("SELECT total_pesewas AS t FROM orders WHERE id = ?")
      .bind(after.id)
      .first();
    expect(row).toEqual({ t: 2500 });

    await live.next(
      (m) => m.t === "stock" && m.items.some((i) => i.id === "fufu" && i.left === 29),
    );
    await live.next((m) => m.t === "order");
    live.ws.close();
  });

  it("an item kept in the order keeps the price it was ordered at", async () => {
    await env.DB.prepare("UPDATE menu_items SET price_pesewas = 900 WHERE id = 'egg'").run();
    await getHallmark(env).reload();
    const res = await edit("ama", ["egg"]);
    const { order } = (await res.json()) as { order: CurrentOrder };
    expect(order.items).toEqual([{ itemId: "egg", name: "Boiled egg", pricePesewas: 500, qty: 1 }]);
    await env.DB.prepare("UPDATE menu_items SET price_pesewas = 500 WHERE id = 'egg'").run();
    await getHallmark(env).reload();
    expect(await k1("fufu")).toBe(30);
  });

  it("refuses what the balance cannot cover, and changes nothing", async () => {
    const res = await edit("ama", ["fufu", "chicken"]); // GH₵ 35 with GH₵ 30
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "not_enough_balance", balancePesewas: 3000 });
    expect(await k1("fufu")).toBe(30);
  });

  it("refuses a sold-out dish, and keeps the order as it was", async () => {
    await send("akos", "POST", "/kitchen/stock/redred", { action: "soldOut" });
    const res = await edit("ama", ["redred"]);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "sold_out", itemId: "redred" });
    const current = await send("ama", "GET", "/orders/current");
    const { order } = (await current.json()) as { order: CurrentOrder };
    expect(order.items.map((i) => i.itemId)).toEqual(["egg"]);
    await send("akos", "POST", "/kitchen/stock/redred", { action: "undo" });
  });

  it("rejects bad edits", async () => {
    expect((await edit("ama", [])).status).toBe(400);
    expect((await edit("ama", ["pizza"])).status).toBe(400);
    expect((await edit("esi", ["egg"])).status).toBe(404); // Esi has no order
    expect((await edit("ben", ["egg"])).status).toBe(403);
  });
});

describe("DELETE /api/orders/current", () => {
  it("cancels: portions go back, it leaves the queue, and a new order is possible", async () => {
    const order = await confirm("esi", ["jollof", "banku"]);
    expect(await k1("jollof")).toBe(29);
    const live = await connect("esi");

    const res = await send("esi", "DELETE", "/orders/current");
    expect(res.status).toBe(200);

    expect(await k1("jollof")).toBe(30);
    expect(await k1("banku")).toBe(30);
    const row = await env.DB.prepare(
      "SELECT status, cancelled_at IS NOT NULL AS stamped FROM orders WHERE id = ?",
    )
      .bind(order.id)
      .first();
    expect(row).toEqual({ status: "CANCELLED", stamped: 1 });
    expect(await live.next((m) => m.t === "order")).toMatchObject({ status: "CANCELLED" });
    live.ws.close();

    expect((await send("esi", "GET", "/orders/current")).status).toBe(404);
    expect((await send("esi", "DELETE", "/orders/current")).status).toBe(404);
    const snap = await getHallmark(env).snapshot();
    expect(snap.openOrders.some((o) => o.id === order.id)).toBe(false);

    // The cancelled PIN is never given out again today.
    const again = await confirm("esi", ["egg"]);
    expect(again.pin).not.toBe(order.pin);
  });
});

describe("once paid", () => {
  it("edit and cancel are refused", async () => {
    // The counter charges in F8; here the order is marked paid directly.
    await env.DB.prepare(
      "UPDATE orders SET status = 'PAID', paid_at = ? WHERE user_id = 'u_kofi' AND date = ?",
    )
      .bind(new Date().toISOString(), today())
      .run();
    await getHallmark(env).reload();

    const editRes = await edit("kofi", ["jollof"]);
    expect(editRes.status).toBe(409);
    expect(await editRes.json()).toEqual({ error: "already_paid" });
    const cancelRes = await send("kofi", "DELETE", "/orders/current");
    expect(cancelRes.status).toBe(409);
    expect(await cancelRes.json()).toEqual({ error: "already_paid" });
  });
});

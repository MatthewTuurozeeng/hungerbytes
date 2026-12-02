import type { ChargeReceipt, CounterHistory, KitchenItem, RefundReceipt } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { call, connect, cookieFor, seed, today } from "./helpers";

const req = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ben = (method: string, path: string, body?: unknown) => req("ben", method, path, body);

const order = async (username: string, itemIds: string[]) => {
  const res = await req(username, "POST", "/orders", { itemIds });
  expect(res.status).toBe(201);
  return ((await res.json()) as { order: { id: string; pin: string; ticket: number } }).order;
};
const charge = async (id: string, body: unknown = {}) => {
  const res = await ben("POST", `/counter/orders/${id}/charge`, body);
  expect(res.status).toBe(200);
  return ((await res.json()) as { receipt: ChargeReceipt }).receipt;
};
const refund = (id: string, restock?: boolean) =>
  ben("POST", `/counter/orders/${id}/refund`, restock === undefined ? {} : { restock });

const setBalance = (userId: string, pesewas: number) =>
  env.DB.prepare(
    "UPDATE meal_plan_accounts SET balance_pesewas = ?, balance_date = ? WHERE user_id = ?",
  )
    .bind(pesewas, today(), userId)
    .run();
const balanceOf = async (userId: string) =>
  (await env.DB.prepare("SELECT balance_pesewas AS b FROM meal_plan_accounts WHERE user_id = ?")
    .bind(userId)
    .first<{ b: number }>())!.b;
const row = (id: string) =>
  env.DB.prepare("SELECT status, refunded_at AS refundedAt FROM orders WHERE id = ?")
    .bind(id)
    .first<{ status: string; refundedAt: string | null }>();
const events = async (id: string) =>
  (
    await env.DB.prepare("SELECT event FROM timing_log WHERE order_id = ? ORDER BY id")
      .bind(id)
      .all<{ event: string }>()
  ).results.map((r) => r.event);
const left = async (itemId: string) => {
  const res = await call("/kitchen/stock", { headers: { cookie: await cookieFor("akos") } });
  return ((await res.json()) as { items: KitchenItem[] }).items.find((i) => i.id === itemId)!.left;
};

beforeAll(async () => {
  await seed();
  await setBalance("u_ama", 5000);
});

describe("C6: refund a paid order", () => {
  let amaOrder: { id: string; pin: string; ticket: number };

  it("puts the Meal Plan part back, the food back on sale, and tells the phone", async () => {
    amaOrder = await order("ama", ["jollof", "chicken"]);
    await charge(amaOrder.id);
    expect(await balanceOf("u_ama")).toBe(2000);
    const jollof = await left("jollof");
    const phone = await connect("ama");

    const res = await refund(amaOrder.id, true);
    expect(res.status).toBe(200);
    const { receipt } = (await res.json()) as { receipt: RefundReceipt };
    expect(receipt).toMatchObject({
      orderId: amaOrder.id,
      walkup: false,
      paymentMethod: "meal_plan",
      totalPesewas: 3000,
      mealPlanPesewas: 3000,
      differencePesewas: 0,
      differenceMethod: null,
      restocked: true,
    });
    expect(await balanceOf("u_ama")).toBe(5000);
    expect(await left("jollof")).toBe(jollof + 1);
    expect(await row(amaOrder.id)).toEqual({ status: "REFUNDED", refundedAt: receipt.refundedAt });
    expect(await events(amaOrder.id)).toContain("refunded");
    await phone.next((m) => m.t === "order" && m.status === "REFUNDED");
    phone.ws.close();
  });

  it("only once, even when pressed twice", async () => {
    const res = await refund(amaOrder.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "already_refunded" });
    expect(await balanceOf("u_ama")).toBe(5000);
  });

  it("its PIN and coupon stop working, and the student can order again", async () => {
    const byPin = await ben("GET", `/counter/orders/by-pin/${amaOrder.pin}`);
    expect(byPin.status).toBe(409);
    expect(await byPin.json()).toMatchObject({ error: "refunded" });
    expect((await ben("POST", `/counter/orders/${amaOrder.id}/reprint`)).status).toBe(409);
    expect((await ben("POST", `/counter/orders/${amaOrder.id}/charge`, {})).status).toBe(409);
    await order("ama", ["egg"]);
  });

  it("a top-up: the Meal Plan part goes back; the cash is the counter's to hand back", async () => {
    const kofi = await order("kofi", ["jollof"]);
    await setBalance("u_kofi", 1000); // GH₵ 15.00 with GH₵ 10.00 left by the counter
    const paid = await charge(kofi.id, { payDifference: "cash" });
    expect(paid).toMatchObject({ mealPlanPesewas: 1000, differencePesewas: 500 });
    const jollof = await left("jollof");

    const res = await refund(kofi.id, false);
    const { receipt } = (await res.json()) as { receipt: RefundReceipt };
    expect(receipt).toMatchObject({
      mealPlanPesewas: 1000,
      differencePesewas: 500,
      differenceMethod: "cash",
      restocked: false,
    });
    expect(await balanceOf("u_kofi")).toBe(1000);
    expect(await left("jollof")).toBe(jollof); // the food was handed over
  });

  it("a walk-up paid by MoMo: all of it is handed back by MoMo", async () => {
    const res = await ben("POST", "/counter/walkup", {
      items: [{ itemId: "egg", qty: 2 }],
      paymentMethod: "momo",
    });
    const { receipt: paid } = (await res.json()) as { receipt: ChargeReceipt };
    const r = await refund(paid.orderId);
    expect(await r.json()).toMatchObject({
      receipt: {
        walkup: true,
        paymentMethod: "momo",
        mealPlanPesewas: 0,
        differencePesewas: 1000,
        differenceMethod: "momo",
      },
    });
  });

  it("the history lists refunds, who did them, and leaves them out of the takings", async () => {
    const res = await ben("GET", "/counter/history");
    const day = (await res.json()) as CounterHistory;
    const ama = day.orders.find((o) => o.id === amaOrder.id)!;
    expect(ama).toMatchObject({ status: "REFUNDED", refundedBy: "Ben", servedBy: "Ben" });
    expect(day.totals).toMatchObject({
      orders: 0,
      totalPesewas: 0,
      refunds: 3,
      refundedPesewas: 3000 + 1500 + 1000,
    });
  });

  it("refuses unpaid, unknown and earlier days' orders, and anyone but the counter", async () => {
    const open = await order("esi", ["egg"]);
    expect(await (await refund(open.id)).json()).toEqual({ error: "not_paid" });
    expect((await refund("nope")).status).toBe(404);

    await env.DB.prepare(
      `INSERT INTO orders (id, date, ticket, pin, user_id, status, total_pesewas, confirmed_at, paid_at, payment_method)
       VALUES ('old', '2026-01-05', 1, '11111', 'u_ama', 'PAID', 500, '2026-01-05T12:00:00.000Z', '2026-01-05T12:05:00.000Z', 'meal_plan')`,
    ).run();
    const old = await refund("old");
    expect(old.status).toBe(409);
    expect(await old.json()).toEqual({ error: "not_today" });

    expect((await req("ama", "POST", `/counter/orders/${open.id}/refund`, {})).status).toBe(403);
    expect(
      (await ben("POST", `/counter/orders/${open.id}/refund`, { restock: "yes" })).status,
    ).toBe(400);
  });
});

describe("C2: the counter cancels an unpaid order", () => {
  it("nothing charged, food back on sale, the phone told, once", async () => {
    const esi = (await (await req("esi", "GET", "/orders/current")).json()) as {
      order: { id: string; ticket: number };
    };
    const eggs = await left("egg");
    const phone = await connect("esi");

    const res = await ben("POST", `/counter/orders/${esi.order.id}/cancel`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ticket: esi.order.ticket });
    expect((await row(esi.order.id))!.status).toBe("CANCELLED");
    expect(await events(esi.order.id)).toContain("cancelled");
    expect(await left("egg")).toBe(eggs + 1);
    await phone.next((m) => m.t === "order" && m.status === "CANCELLED");
    phone.ws.close();

    const again = await ben("POST", `/counter/orders/${esi.order.id}/cancel`);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "cancelled" });
  });

  it("a paid order is refunded instead", async () => {
    await setBalance("u_kofi", 5000);
    const kofi = await order("kofi", ["egg"]);
    await charge(kofi.id);
    const res = await ben("POST", `/counter/orders/${kofi.id}/cancel`);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "already_paid" });
  });
});

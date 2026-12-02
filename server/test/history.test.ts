import type { CounterHistory, CurrentOrder, HistoryOrder } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, cookieFor, seed } from "./helpers";

/** Order history: the student's own (S8, S9) and the counter's day (C6). */

const req = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async <T>(res: Response) => (await res.json()) as T;

let cancelled: string;
let paid: string;
let short: string;

beforeAll(async () => {
  await seed();
  await env.DB.batch(
    [
      "DELETE FROM timing_log",
      "DELETE FROM meal_plan_charges",
      "DELETE FROM order_items",
      "DELETE FROM orders",
      `UPDATE meal_plan_accounts SET balance_pesewas = CASE user_id
         WHEN 'u_ama' THEN 3000 WHEN 'u_kofi' THEN 1500 WHEN 'u_esi' THEN 11000
         ELSE balance_pesewas END`,
    ].map((q) => env.DB.prepare(q)),
  );
  await getHallmark(env).reload();

  // Esi: an order she cancels, then 2 × chicken and a water, paid from her Meal Plan.
  let r = await req("esi", "POST", "/orders", { items: [{ itemId: "egg", qty: 1 }] });
  cancelled = (await json<{ order: CurrentOrder }>(r)).order.id;
  await req("esi", "DELETE", "/orders/current");
  r = await req("esi", "POST", "/orders", {
    items: [
      { itemId: "chicken", qty: 2 },
      { itemId: "water_small", qty: 1 },
    ],
  });
  paid = (await json<{ order: CurrentOrder }>(r)).order.id;
  expect((await req("ben", "POST", `/counter/orders/${paid}/charge`, {})).status).toBe(200);

  // Kofi (GH₵ 15.00) takes a GH₵ 30.00 order; the counter adds a dish and he pays GH₵ 15.00 in cash.
  r = await req("kofi", "POST", "/orders", { items: [{ itemId: "jollof", qty: 1 }] });
  short = (await json<{ order: CurrentOrder }>(r)).order.id;
  await req("ben", "PUT", `/counter/orders/${short}/items`, {
    items: [
      { itemId: "jollof", qty: 1 },
      { itemId: "chicken", qty: 1 },
    ],
  });
  expect(
    (await req("ben", "POST", `/counter/orders/${short}/charge`, { payDifference: "cash" })).status,
  ).toBe(200);

  // Two walk-ups: cash and MoMo.
  for (const paymentMethod of ["cash", "momo"]) {
    const w = await req("ben", "POST", "/counter/walkup", {
      items: [{ itemId: "coke", qty: 2 }],
      paymentMethod,
    });
    expect(w.status).toBe(201);
  }
});

describe("S8 · a student's order history", () => {
  it("lists their own orders, newest first, with how each was paid", async () => {
    const r = await req("esi", "GET", "/orders/history");
    expect(r.status).toBe(200);
    const { orders, nextBefore } = await json<{ orders: HistoryOrder[]; nextBefore: null }>(r);
    expect(nextBefore).toBeNull();
    expect(orders.map((o) => [o.id, o.status])).toEqual([
      [paid, "PAID"],
      [cancelled, "CANCELLED"],
    ]);
    expect(orders[0]).toMatchObject({
      totalPesewas: 2 * 1500 + 200,
      paymentMethod: "meal_plan",
      mealPlanPesewas: 3200,
      differencePesewas: 0,
      items: [
        { itemId: "chicken", name: "Chicken thigh", qty: 2, pricePesewas: 1500 },
        { itemId: "water_small", name: "Water 0.5 L", qty: 1, pricePesewas: 200 },
      ],
    });
    expect(orders[1]).toMatchObject({ paymentMethod: null, cancelledAt: expect.any(String) });
    // Not the counter's details.
    expect(orders[0]).not.toHaveProperty("servedBy");
    expect(orders[0]).not.toHaveProperty("student");
  });

  it("pages by time: before the newest gives the rest", async () => {
    const { orders } = await json<{ orders: HistoryOrder[] }>(
      await req("esi", "GET", "/orders/history"),
    );
    const r = await req(
      "esi",
      "GET",
      `/orders/history?before=${encodeURIComponent(orders[0]!.confirmedAt)}`,
    );
    expect((await json<{ orders: HistoryOrder[] }>(r)).orders.map((o) => o.id)).toEqual([
      cancelled,
    ]);
    expect((await req("esi", "GET", "/orders/history?before=yesterday")).status).toBe(400);
  });

  it("one order, with a difference paid in cash; never another student's", async () => {
    const r = await req("kofi", "GET", `/orders/history/${short}`);
    expect(r.status).toBe(200);
    expect((await json<{ order: HistoryOrder }>(r)).order).toMatchObject({
      totalPesewas: 3000,
      mealPlanPesewas: 1500,
      differencePesewas: 1500,
      differenceMethod: "cash",
    });
    expect((await req("ama", "GET", `/orders/history/${short}`)).status).toBe(404);
    const ama = await json<{ orders: HistoryOrder[] }>(await req("ama", "GET", "/orders/history"));
    expect(ama.orders).toEqual([]);
  });

  it("is for students only", async () => {
    expect((await req("ben", "GET", "/orders/history")).status).toBe(403);
  });
});

describe("C6 · the counter's history", () => {
  it("shows today's paid orders with the method, the student and the cashier", async () => {
    const r = await req("ben", "GET", "/counter/history");
    expect(r.status).toBe(200);
    const day = await json<CounterHistory>(r);
    // Paid only: Esi's cancelled order is not in it. Last paid first.
    expect(day.orders.map((o) => o.paymentMethod)).toEqual([
      "momo",
      "cash",
      "meal_plan",
      "meal_plan",
    ]);
    const kofi = day.orders.find((o) => o.id === short)!;
    expect(kofi).toMatchObject({
      student: { name: "Kofi Boateng", studentId: expect.any(String) },
      servedBy: "Ben",
      differenceMethod: "cash",
    });
    expect(day.orders[0]).toMatchObject({ student: null, servedBy: "Ben", totalPesewas: 1600 });
    expect(day.totals).toEqual({
      orders: 4,
      totalPesewas: 3200 + 3000 + 1600 + 1600,
      mealPlanPesewas: 3200 + 1500,
      cashPesewas: 1500 + 1600,
      momoPesewas: 1600,
      refunds: 0,
      refundedPesewas: 0,
    });
  });

  it("another day, and a bad date", async () => {
    const r = await req("ben", "GET", "/counter/history?date=2020-01-01");
    expect(await json<CounterHistory>(r)).toMatchObject({
      date: "2020-01-01",
      orders: [],
      totals: { orders: 0, totalPesewas: 0 },
    });
    expect((await req("ben", "GET", "/counter/history?date=28-11-2026")).status).toBe(400);
  });

  it("is for the counter only", async () => {
    expect((await req("esi", "GET", "/counter/history")).status).toBe(403);
    expect((await req("akos", "GET", "/counter/history")).status).toBe(403);
  });
});

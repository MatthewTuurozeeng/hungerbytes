import type { ChargeReceipt, CounterHistory, CounterOrder, CurrentOrder } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, cookieFor, seed, today } from "./helpers";

/**
 * A student with a little left on the Meal Plan orders something that costs
 * more, and pays the rest by cash or MoMo at the counter: GH₵ 10.00 left, a
 * GH₵ 15.00 chicken, Meal Plan 10 and cash 5. One order, one coupon, and the
 * records say exactly how it was paid.
 */
beforeEach(async () => {
  await seed();
  // Each test starts with no orders and GH₵ 10.00 left for Ama.
  await env.DB.batch(
    [
      "DELETE FROM timing_log",
      "DELETE FROM meal_plan_charges",
      "DELETE FROM order_items",
      "DELETE FROM orders",
    ].map((q) => env.DB.prepare(q)),
  );
  await env.DB.prepare(
    "UPDATE meal_plan_accounts SET balance_pesewas = 1000, balance_date = ? WHERE user_id = 'u_ama'",
  )
    .bind(today())
    .run();
  // Hallmark keeps today's open orders: read them again from the fresh database.
  expect((await req("admin", "POST", "/admin/live/reload")).status).toBe(200);
});

const req = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const chicken = [{ itemId: "chicken", qty: 1 }]; // GH₵ 15.00
const savedTopUp = async (id: string) =>
  (
    await env.DB.prepare("SELECT top_up_method AS m FROM orders WHERE id = ?")
      .bind(id)
      .first<{ m: string | null }>()
  )?.m;

describe("ordering beyond the Meal Plan balance, with a top-up", () => {
  it("is refused without saying how the rest will be paid, as before", async () => {
    const res = await req("ama", "POST", "/orders", { items: chicken });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "not_enough_balance", balancePesewas: 1000 });
  });

  it("is taken with cash or MoMo for the rest, and kept on the order", async () => {
    const res = await req("ama", "POST", "/orders", { items: chicken, topUp: "cash" });
    expect(res.status).toBe(201);
    const { order } = (await res.json()) as { order: CurrentOrder };
    expect(order).toMatchObject({ totalPesewas: 1500, topUpMethod: "cash" });
    expect(await savedTopUp(order.id)).toBe("cash");
  });

  it("isn't kept when the balance covers the order anyway", async () => {
    const res = await req("ama", "POST", "/orders", {
      items: [{ itemId: "egg", qty: 1 }],
      topUp: "momo",
    });
    const { order } = (await res.json()) as { order: CurrentOrder };
    expect(order.topUpMethod).toBeNull();
    expect(await savedTopUp(order.id)).toBeNull();
  });

  it("the counter sees the student's choice, and charges Meal Plan 10 + cash 5", async () => {
    const { order } = (await (
      await req("ama", "POST", "/orders", { items: chicken, topUp: "cash" })
    ).json()) as { order: CurrentOrder };

    const found = (await (
      await req("ben", "GET", `/counter/orders/by-pin/${order.pin}`)
    ).json()) as {
      order: CounterOrder;
    };
    expect(found.order).toMatchObject({ balancePesewas: 1000, topUpMethod: "cash" });

    const res = await req("ben", "POST", `/counter/orders/${order.id}/charge`, {
      payDifference: "cash",
    });
    expect(res.status).toBe(200);
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      paymentMethod: "meal_plan",
      totalPesewas: 1500,
      mealPlanPesewas: 1000,
      differencePesewas: 500,
      differenceMethod: "cash",
      newBalancePesewas: 0,
    });

    // The day's records: GH₵ 10.00 under Meal Plan and GH₵ 5.00 under cash.
    const history = (await (await req("ben", "GET", "/counter/history")).json()) as CounterHistory;
    expect(history.totals).toMatchObject({
      mealPlanPesewas: 1000,
      cashPesewas: 500,
      momoPesewas: 0,
    });
  });

  it("the student can change their mind at the counter: MoMo instead of cash", async () => {
    const { order } = (await (
      await req("ama", "POST", "/orders", { items: chicken, topUp: "cash" })
    ).json()) as { order: CurrentOrder };
    const res = await req("ben", "POST", `/counter/orders/${order.id}/charge`, {
      payDifference: "momo",
    });
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({ differencePesewas: 500, differenceMethod: "momo" });
  });

  it("an edit says again how the rest is paid, and drops it when no longer needed", async () => {
    await req("ama", "POST", "/orders", { items: [{ itemId: "egg", qty: 1 }] });

    // Adding the chicken goes over GH₵ 10.00: refused without a top-up.
    const lines = [
      { itemId: "egg", qty: 1 },
      { itemId: "chicken", qty: 1 },
    ];
    expect((await req("ama", "PATCH", "/orders/current", { items: lines })).status).toBe(409);
    const over = await req("ama", "PATCH", "/orders/current", { items: lines, topUp: "momo" });
    expect(((await over.json()) as { order: CurrentOrder }).order.topUpMethod).toBe("momo");

    // Back to just the egg: the Meal Plan covers it, so there is no top-up.
    const back = await req("ama", "PATCH", "/orders/current", {
      items: [{ itemId: "egg", qty: 1 }],
    });
    const { order } = (await back.json()) as { order: CurrentOrder };
    expect(order.topUpMethod).toBeNull();
    expect(await savedTopUp(order.id)).toBeNull();
  });

  it("the counter's own edit keeps the student's choice", async () => {
    const { order } = (await (
      await req("ama", "POST", "/orders", { items: chicken, topUp: "momo" })
    ).json()) as { order: CurrentOrder };
    const res = await req("ben", "PUT", `/counter/orders/${order.id}/items`, {
      items: [
        { itemId: "chicken", qty: 1 },
        { itemId: "egg", qty: 1 },
      ],
    });
    expect(res.status).toBe(200);
    expect(await savedTopUp(order.id)).toBe("momo");
  });
});

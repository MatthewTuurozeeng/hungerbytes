import type { ChargeReceipt, CounterOrder, CurrentOrder, KitchenItem } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, connect, cookieFor, seed, today } from "./helpers";

let ama: CurrentOrder;
let kofi: CurrentOrder;
let esi: CurrentOrder;

const req = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const confirm = async (username: string, itemIds: string[]) => {
  const res = await req(username, "POST", "/orders", { itemIds });
  expect(res.status).toBe(201);
  return ((await res.json()) as { order: CurrentOrder }).order;
};

const ben = (method: string, path: string, body?: unknown) => req("ben", method, path, body);

const timing = async (orderId: string) =>
  (
    await env.DB.prepare("SELECT event FROM timing_log WHERE order_id = ? ORDER BY id")
      .bind(orderId)
      .all<{ event: string }>()
  ).results.map((r) => r.event);

const balanceOf = async (userId: string) =>
  (
    await env.DB.prepare("SELECT balance_pesewas AS b FROM meal_plan_accounts WHERE user_id = ?")
      .bind(userId)
      .first<{ b: number }>()
  )?.b;

beforeAll(async () => {
  await seed();
  ama = await confirm("ama", ["jollof", "chicken"]);
  kofi = await confirm("kofi", ["egg"]);
  esi = await confirm("esi", ["banku", "fufu", "egg"]); // GH₵ 75.00
});

describe("C1: find", () => {
  it("finds Ama's order by PIN, with name, items and her balance now", async () => {
    const typedAt = new Date(Date.now() - 3000).toISOString();
    const res = await ben("GET", `/counter/orders/by-pin/${ama.pin}?typedAt=${typedAt}`);
    expect(res.status).toBe(200);
    const { order } = (await res.json()) as { order: CounterOrder };
    expect(order).toEqual({
      id: ama.id,
      ticket: ama.ticket,
      pin: ama.pin,
      status: "CALLED",
      student: { name: "Ama Mensah", studentId: "51232026" },
      items: [
        { itemId: "jollof", name: "Jollof rice", pricePesewas: 1500, qty: 1 },
        { itemId: "chicken", name: "Chicken thigh", pricePesewas: 1500, qty: 1 },
      ],
      totalPesewas: 3000,
      balancePesewas: 3000,
      topUpMethod: null, // her Meal Plan covers it
    });
    expect(await timing(ama.id)).toEqual(["pin_typed", "found"]);
  });

  it("accepts the PIN with its space, as the student's phone shows it", async () => {
    const spaced = encodeURIComponent(`${kofi.pin.slice(0, 3)} ${kofi.pin.slice(3)}`);
    expect((await ben("GET", `/counter/orders/by-pin/${spaced}`)).status).toBe(200);
  });

  it("unknown and malformed PINs", async () => {
    const res = await ben("GET", "/counter/orders/by-pin/99999");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
    expect((await ben("GET", "/counter/orders/by-pin/123")).status).toBe(400);
  });

  it("F3 finds open orders by name or student ID", async () => {
    const byName = await ben("GET", "/counter/orders/search?name=mens");
    const { results } = (await byName.json()) as { results: { pin: string; name: string }[] };
    expect(results).toEqual([expect.objectContaining({ pin: ama.pin, name: "Ama Mensah" })]);

    const byId = await ben("GET", "/counter/orders/search?name=5125");
    expect(((await byId.json()) as { results: unknown[] }).results).toHaveLength(1);
    expect((await ben("GET", "/counter/orders/search?name=a")).status).toBe(400);
  });

  it("is for the counter only", async () => {
    expect((await req("ama", "GET", `/counter/orders/by-pin/${ama.pin}`)).status).toBe(403);
    expect((await req("akos", "GET", "/counter/orders/search?name=ama")).status).toBe(403);
  });
});

describe("C2 → C3: charge", () => {
  it("charges Ama's Meal Plan once, marks it PAID and tells her phone", async () => {
    const phone = await connect("ama");
    const res = await ben("POST", `/counter/orders/${ama.id}/charge`, {});
    expect(res.status).toBe(200);
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      orderId: ama.id,
      ticket: ama.ticket,
      totalPesewas: 3000,
      mealPlanPesewas: 3000,
      differencePesewas: 0,
      differenceMethod: null,
      newBalancePesewas: 0,
    });

    expect(await balanceOf("u_ama")).toBe(0);
    const row = await env.DB.prepare("SELECT status, paid_at FROM orders WHERE id = ?")
      .bind(ama.id)
      .first<{ status: string; paid_at: string }>();
    expect(row).toEqual({ status: "PAID", paid_at: receipt.paidAt });
    expect(await phone.next((m) => m.t === "order")).toMatchObject({ status: "PAID" });
    phone.ws.close();

    const snap = await getHallmark(env).snapshot();
    expect(snap.openOrders.map((o) => o.id)).not.toContain(ama.id);
    // Ama can't edit or cancel a paid order.
    expect((await req("ama", "DELETE", "/orders/current")).status).toBe(409);
  });

  it("pressing Enter twice: two charges at once still charge once", async () => {
    const [a, b] = await Promise.all([
      ben("POST", `/counter/orders/${kofi.id}/charge`, {}),
      ben("POST", `/counter/orders/${kofi.id}/charge`, {}),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const second = a.status === 409 ? a : b;
    expect(await second.json()).toMatchObject({ error: "already_paid" });

    const charges = await env.DB.prepare(
      "SELECT count(*) AS n FROM meal_plan_charges WHERE order_id = ?",
    )
      .bind(kofi.id)
      .first<{ n: number }>();
    expect(charges?.n).toBe(1);
    expect(await balanceOf("u_kofi")).toBe(1000);
  });

  it("a paid PIN is a C5 error, with when it was paid", async () => {
    const res = await ben("GET", `/counter/orders/by-pin/${ama.pin}`);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "already_paid", orderId: ama.id });
  });

  it("the coupon print and reprint are logged: found, charged, printed rows", async () => {
    expect((await ben("POST", `/counter/orders/${ama.id}/printed`)).status).toBe(200);
    expect((await ben("POST", `/counter/orders/${ama.id}/reprint`)).status).toBe(200);
    expect(await timing(ama.id)).toEqual(["pin_typed", "found", "charged", "printed", "reprinted"]);
    // Only a paid order has a coupon.
    expect((await ben("POST", `/counter/orders/${esi.id}/printed`)).status).toBe(409);
    expect((await ben("POST", "/counter/orders/nope/printed")).status).toBe(404);
  });
});

describe("C5: balance too low (fix 13)", () => {
  it("lists the problem, then charges once an item is removed", async () => {
    // Esi spent some of her balance since ordering: GH₵ 70.00 for a GH₵ 75.00 order.
    await env.DB.prepare(
      "UPDATE meal_plan_accounts SET balance_pesewas = 7000 WHERE user_id = 'u_esi'",
    ).run();

    const found = await ben("GET", `/counter/orders/by-pin/${esi.pin}`);
    expect(((await found.json()) as { order: CounterOrder }).order.balancePesewas).toBe(7000);

    const low = await ben("POST", `/counter/orders/${esi.id}/charge`, {});
    expect(low.status).toBe(409);
    expect(await low.json()).toMatchObject({
      error: "balance_too_low",
      balancePesewas: 7000,
      totalPesewas: 7500,
    });

    const eggBefore = await eggLeft();
    expect(
      (await ben("POST", `/counter/orders/${esi.id}/charge`, { removeItemIds: ["pizza"] })).status,
    ).toBe(400);
    const res = await ben("POST", `/counter/orders/${esi.id}/charge`, { removeItemIds: ["egg"] });
    expect(res.status).toBe(200);
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      totalPesewas: 7000,
      mealPlanPesewas: 7000,
      newBalancePesewas: 0,
    });
    expect(receipt.items.map((i) => i.itemId)).toEqual(["banku", "fufu"]);
    expect(await eggLeft()).toBe(eggBefore + 1);
  });

  it("or the student pays the difference by MoMo", async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (id, username, display_name, role, password_hash, salt) VALUES ('u_yaw', 'yaw', 'Yaw', 'student', 'x', 'x')",
      ),
      env.DB.prepare(
        "INSERT INTO meal_plan_accounts (user_id, balance_pesewas) VALUES ('u_yaw', 2000)",
      ),
    ]);
    const hallmark = getHallmark(env);
    const confirmed = await hallmark.confirmOrder("u_yaw", [{ itemId: "jollof", qty: 1 }]);
    if (!confirmed.ok) throw new Error(confirmed.error);
    await env.DB.prepare(
      "UPDATE meal_plan_accounts SET balance_pesewas = 1000 WHERE user_id = 'u_yaw'",
    ).run();

    const res = await ben("POST", `/counter/orders/${confirmed.order.id}/charge`, {
      payDifference: "momo",
    });
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      totalPesewas: 1500,
      mealPlanPesewas: 1000,
      differencePesewas: 500,
      differenceMethod: "momo",
      newBalancePesewas: 0,
    });
    const row = await env.DB.prepare(
      "SELECT difference_pesewas AS d, difference_method AS m FROM orders WHERE id = ?",
    )
      .bind(confirmed.order.id)
      .first();
    expect(row).toEqual({ d: 500, m: "momo" });
  });
});

describe("C2: the whole order by cash or MoMo", () => {
  const student = async (id: string, balance: number | null) => {
    await env.DB.prepare(
      "INSERT INTO users (id, username, display_name, role, password_hash, salt) VALUES (?, ?, ?, 'student', 'x', 'x')",
    )
      .bind(`u_${id}`, id, id)
      .run();
    await env.DB.prepare(
      "INSERT INTO meal_plan_accounts (user_id, balance_pesewas, balance_date) VALUES (?, 2000, ?)",
    )
      .bind(`u_${id}`, today())
      .run();
    const r = await getHallmark(env).confirmOrder(`u_${id}`, [{ itemId: "jollof", qty: 1 }]);
    if (!r.ok) throw new Error(r.error);
    if (balance === null)
      await env.DB.prepare("DELETE FROM meal_plan_accounts WHERE user_id = ?")
        .bind(`u_${id}`)
        .run();
    else
      await env.DB.prepare("UPDATE meal_plan_accounts SET balance_pesewas = ? WHERE user_id = ?")
        .bind(balance, `u_${id}`)
        .run();
    return r.order.id;
  };
  const chargesOf = async (orderId: string) =>
    (await env.DB.prepare("SELECT count(*) AS n FROM meal_plan_charges WHERE order_id = ?")
      .bind(orderId)
      .first<{ n: number }>())!.n;
  const saved = (orderId: string) =>
    env.DB.prepare(
      "SELECT payment_method AS p, difference_pesewas AS d, difference_method AS m FROM orders WHERE id = ?",
    )
      .bind(orderId)
      .first();

  it("leaves the Meal Plan alone, even with enough on it, and is taken once", async () => {
    const id = await student("abena", 2000);
    const [a, b] = await Promise.all([
      ben("POST", `/counter/orders/${id}/charge`, { payAll: "momo" }),
      ben("POST", `/counter/orders/${id}/charge`, { payAll: "momo" }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const { receipt } = (await (a.status === 200 ? a : b).json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      walkup: false,
      paymentMethod: "momo",
      totalPesewas: 1500,
      mealPlanPesewas: 0,
      differencePesewas: 0,
      differenceMethod: null,
      newBalancePesewas: 2000,
    });
    expect(await balanceOf("u_abena")).toBe(2000);
    expect(await chargesOf(id)).toBe(0);
    expect(await saved(id)).toEqual({ p: "momo", d: 0, m: null });
    expect((await ben("POST", `/counter/orders/${id}/charge`, {})).status).toBe(409);
  });

  it("a difference with nothing left on the Meal Plan is the whole order", async () => {
    const id = await student("yaa", 0);
    expect((await ben("POST", `/counter/orders/${id}/charge`, {})).status).toBe(409);
    const res = await ben("POST", `/counter/orders/${id}/charge`, { payDifference: "cash" });
    expect(res.status).toBe(200);
    expect(await saved(id)).toEqual({ p: "cash", d: 0, m: null });
    expect(await chargesOf(id)).toBe(0);
  });

  it("works for a student with no Meal Plan", async () => {
    const id = await student("kwesi", null);
    expect((await ben("POST", `/counter/orders/${id}/charge`, {})).status).toBe(409);
    expect((await ben("POST", `/counter/orders/${id}/charge`, { payAll: "cash" })).status).toBe(
      200,
    );
  });

  it("counts as cash and MoMo in the day's totals, not Meal Plan", async () => {
    const res = await ben("GET", "/counter/history");
    const { orders } = (await res.json()) as {
      orders: {
        paymentMethod: string;
        mealPlanPesewas: number;
        student: { name: string } | null;
      }[];
    };
    expect(orders.find((o) => o.student?.name === "abena")).toMatchObject({
      paymentMethod: "momo",
      mealPlanPesewas: 0,
    });
  });
});

describe("C5: expired and cancelled PINs", () => {
  it("expired shows when; cancelled reads as not found", async () => {
    const add = (id: string, ticket: number, pin: string, status: string, extra = "") =>
      env.DB.prepare(
        `INSERT INTO orders (id, date, ticket, pin, user_id, status, total_pesewas, confirmed_at${extra ? ", expired_at" : ""})
         VALUES (?, ?, ?, ?, 'u_ama', ?, 500, ?${extra ? ", ?" : ""})`,
      )
        .bind(
          id,
          today(),
          ticket,
          pin,
          status,
          `${today()}T12:00:00.000Z`,
          ...(extra ? [extra] : []),
        )
        .run();
    await add("x1", 901, "71234", "EXPIRED", `${today()}T12:44:00.000Z`);
    await add("x2", 902, "71235", "CANCELLED");

    const expired = await ben("GET", "/counter/orders/by-pin/71234");
    expect(expired.status).toBe(409);
    expect(await expired.json()).toEqual({
      error: "expired",
      expiredAt: `${today()}T12:44:00.000Z`,
    });
    expect((await ben("GET", "/counter/orders/by-pin/71235")).status).toBe(404);
    expect((await ben("POST", "/counter/orders/x1/charge", {})).status).toBe(409);
  });
});

async function eggLeft() {
  const res = await call("/kitchen/stock", { headers: { cookie: await cookieFor("akos") } });
  return ((await res.json()) as { items: KitchenItem[] }).items.find((i) => i.id === "egg")!.left;
}

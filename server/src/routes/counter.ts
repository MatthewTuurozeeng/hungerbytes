import {
  ChargeBody,
  CounterHistoryQuery,
  FindByPinQuery,
  NameSearchQuery,
  OrderBody,
  PinParam,
  RefundBody,
  WalkupBody,
  historyTotals,
  type CounterHistory,
  type CounterOrder,
} from "@hungerbytes/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { accraDate, schema, type Db } from "../db";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";
import { historyOrders } from "../history";
import { SimulatedMealPlan } from "../mealplan/SimulatedMealPlan";

const CHARGE_STATUS = {
  not_found: 404,
  expired: 409,
  already_paid: 409,
  cancelled: 409,
  refunded: 409,
  balance_too_low: 409,
  no_meal_plan: 409,
  empty_order: 400,
  not_in_order: 400,
} as const;

/** A first keystroke older than this is not a real "PIN typed" time; it is not logged. */
const MAX_TYPING_MS = 10 * 60_000;

/** C2: the order with the student's name, items and balance read right now. */
async function counterOrder(
  db: Db,
  order: typeof schema.orders.$inferSelect,
): Promise<CounterOrder> {
  const [user] = await db
    .select({ name: schema.users.displayName, studentId: schema.users.studentId })
    .from(schema.users)
    .where(eq(schema.users.id, order.userId!));
  const items = await db
    .select({
      itemId: schema.orderItems.itemId,
      pricePesewas: schema.orderItems.pricePesewas,
      qty: schema.orderItems.qty,
      name: schema.menuItems.name,
    })
    .from(schema.orderItems)
    .innerJoin(schema.menuItems, eq(schema.menuItems.id, schema.orderItems.itemId))
    .where(eq(schema.orderItems.orderId, order.id))
    .orderBy(asc(schema.menuItems.sort));
  const balance = await new SimulatedMealPlan(db).balance(order.userId!);
  return {
    id: order.id,
    ticket: order.ticket,
    pin: order.pin,
    status: order.status,
    student: { name: user?.name ?? "Unknown", studentId: user?.studentId ?? null },
    items,
    totalPesewas: order.totalPesewas,
    balancePesewas: balance ?? 0,
    topUpMethod: order.topUpMethod ?? null,
  };
}

/** Counter routes (C1–C5). Every route here is behind requireRole("counter") (see index.ts). */
export const counter = new Hono<AppEnv>()
  /** C1 → C2: find today's order by PIN. Paid, expired and unknown PINs are C5 errors. */
  .get("/orders/by-pin/:pin", async (c) => {
    const pin = PinParam.safeParse({ pin: c.req.param("pin") });
    const query = FindByPinQuery.safeParse(c.req.query());
    if (!pin.success || !query.success) return c.json({ error: "invalid_request" }, 400);
    const db = c.get("db");

    const [order] = await db
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.date, accraDate()), eq(schema.orders.pin, pin.data.pin)));
    // A cancelled order's PIN stops working (S5b), so it reads as not found.
    if (!order || order.status === "CANCELLED") return c.json({ error: "not_found" }, 404);
    if (order.status === "EXPIRED") {
      return c.json({ error: "expired", expiredAt: order.expiredAt }, 409);
    }
    if (order.status === "PAID" || order.status === "COLLECTED") {
      return c.json({ error: "already_paid", paidAt: order.paidAt, orderId: order.id }, 409);
    }
    if (order.status === "REFUNDED") {
      return c.json({ error: "refunded", refundedAt: order.refundedAt }, 409);
    }

    const now = new Date();
    const counterUserId = c.get("user")!.id;
    const typedAt = query.data.typedAt;
    const typedOk =
      typedAt &&
      Date.parse(typedAt) <= now.getTime() &&
      now.getTime() - Date.parse(typedAt) <= MAX_TYPING_MS;
    await db
      .insert(schema.timingLog)
      .values([
        ...(typedOk
          ? [{ orderId: order.id, event: "pin_typed" as const, at: typedAt, counterUserId }]
          : []),
        { orderId: order.id, event: "found", at: now.toISOString(), counterUserId },
      ]);

    return c.json({ order: await counterOrder(db, order) });
  })

  /**
   * C6 · History: a day's paid orders (today unless `date` is given), last paid
   * first, each with how it was paid and who charged it, and the day's totals
   * by Meal Plan, cash and MoMo. Refunded orders are listed too, outside the totals.
   */
  .get("/history", async (c) => {
    const query = CounterHistoryQuery.safeParse(c.req.query());
    if (!query.success) return c.json({ error: "invalid_request" }, 400);
    const date = query.data.date ?? accraDate();
    const orders = await historyOrders(
      c.get("db"),
      and(
        eq(schema.orders.date, date),
        inArray(schema.orders.status, ["PAID", "COLLECTED", "REFUNDED"]),
      )!,
    );
    orders.sort((a, b) => (b.paidAt ?? "").localeCompare(a.paidAt ?? "") || b.ticket - a.ticket);
    return c.json({ date, orders, totals: historyTotals(orders) } satisfies CounterHistory);
  })

  /** F3: today's open orders whose student name or ID contains the text. */
  .get("/orders/search", async (c) => {
    const parsed = NameSearchQuery.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const text = parsed.data.name.toLowerCase();
    const results = await c
      .get("db")
      .select({
        id: schema.orders.id,
        ticket: schema.orders.ticket,
        pin: schema.orders.pin,
        status: schema.orders.status,
        totalPesewas: schema.orders.totalPesewas,
        name: schema.users.displayName,
        studentId: schema.users.studentId,
      })
      .from(schema.orders)
      .innerJoin(schema.users, eq(schema.users.id, schema.orders.userId))
      .where(
        and(
          eq(schema.orders.date, accraDate()),
          inArray(schema.orders.status, ["WAITING", "CALLED"]),
          sql`(instr(lower(${schema.users.displayName}), ${text}) > 0 OR instr(coalesce(${schema.users.studentId}, ''), ${text}) > 0)`,
        ),
      )
      .orderBy(asc(schema.orders.ticket))
      .limit(10);
    return c.json({ results });
  })

  /**
   * C2 · Edit order: the student at the desk adds or changes items. Takes and
   * returns stock like S6 and sends the new items to the student's phone.
   * Answers with the order as C2 shows it, balance read again.
   */
  .put("/orders/:id/items", async (c) => {
    const parsed = OrderBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const id = c.req.param("id");
    const result = await getHallmark(c.env).counterEditOrder(id, parsed.data.items);
    if (!result.ok) {
      const { error, itemId, paidAt, expiredAt } = result;
      const status =
        error === "sold_out" || error === "not_editable"
          ? 409
          : error === "unknown_item"
            ? 400
            : CHARGE_STATUS[error];
      return c.json({ error, itemId, paidAt, expiredAt }, status);
    }
    const db = c.get("db");
    const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    return c.json({ order: await counterOrder(db, order!) });
  })

  /** C2 → C3: charge the Meal Plan (or take cash or MoMo) once and mark the order PAID. */
  .post("/orders/:id/charge", async (c) => {
    const parsed = ChargeBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const result = await getHallmark(c.env).charge(
      c.req.param("id"),
      c.get("user")!.id,
      parsed.data,
    );
    if (!result.ok) {
      const { error, itemId, paidAt, expiredAt, balancePesewas, totalPesewas } = result;
      return c.json(
        { error, itemId, paidAt, expiredAt, balancePesewas, totalPesewas },
        CHARGE_STATUS[error],
      );
    }
    return c.json({ receipt: result.receipt });
  })

  /** C2 · Cancel the unpaid order of the student at the desk. Nothing was charged. */
  .post("/orders/:id/cancel", async (c) => {
    const result = await getHallmark(c.env).counterCancel(c.req.param("id"), c.get("user")!.id);
    if (!result.ok) {
      const { error, paidAt, expiredAt } = result;
      return c.json({ error, paidAt, expiredAt }, CHARGE_STATUS[error]);
    }
    return c.json({ ok: true, ticket: result.ticket });
  })

  /**
   * C6 · Refund a paid order (today's only): the Meal Plan part goes back on
   * the Meal Plan; the counter hands back cash and MoMo. `restock` puts the
   * portions back on sale.
   */
  .post("/orders/:id/refund", async (c) => {
    const parsed = RefundBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const result = await getHallmark(c.env).refund(
      c.req.param("id"),
      c.get("user")!.id,
      parsed.data,
    );
    if (!result.ok) {
      const { error, refundedAt } = result;
      return c.json({ error, refundedAt }, error === "not_found" ? 404 : 409);
    }
    return c.json({ receipt: result.receipt });
  })

  /**
   * C4 · walk-up: a visitor pays cash or mobile money. Stock is taken through
   * Hallmark like any order; it is paid at once and skips the virtual queue.
   */
  .post("/walkup", async (c) => {
    const parsed = WalkupBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const result = await getHallmark(c.env).walkup(c.get("user")!.id, parsed.data);
    if (!result.ok) {
      const { error, itemId, left } = result;
      return c.json({ error, itemId, left }, error === "sold_out" ? 409 : 400);
    }
    return c.json({ receipt: result.receipt }, 201);
  })

  /** The coupon went to the printer (C3). */
  .post("/orders/:id/printed", (c) => logPrint(c, "printed"))
  /** Reprint coupon (F5, fix 4). */
  .post("/orders/:id/reprint", (c) => logPrint(c, "reprinted"));

/** Log a print of a paid order's coupon to the timing log. */
async function logPrint(c: Context<AppEnv>, event: "printed" | "reprinted") {
  const db = c.get("db");
  const orderId = c.req.param("id")!;
  const [order] = await db
    .select({ status: schema.orders.status })
    .from(schema.orders)
    .where(eq(schema.orders.id, orderId));
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.status !== "PAID" && order.status !== "COLLECTED") {
    return c.json({ error: "not_paid" }, 409);
  }
  await db.insert(schema.timingLog).values({
    orderId,
    event,
    at: new Date().toISOString(),
    counterUserId: c.get("user")!.id,
  });
  return c.json({ ok: true });
}

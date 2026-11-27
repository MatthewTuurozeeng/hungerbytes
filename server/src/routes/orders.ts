import { OrderBody } from "@hungerbytes/core";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { accraDate, schema } from "../db";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";

const STATUS = {
  has_open_order: 409,
  sold_out: 409,
  not_enough_balance: 409,
  no_meal_plan: 409,
  unknown_item: 400,
  not_editable: 409,
  already_paid: 409,
  no_open_order: 404,
} as const;

/**
 * Student orders. Students only (see index.ts). The student is always the
 * signed-in user, never an ID from the request (README section 5, layer 6).
 */
export const orders = new Hono<AppEnv>()
  /** Confirm an order: balance and stock are checked again, then a PIN and ticket are given. */
  .post("/", async (c) => {
    const parsed = OrderBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const result = await getHallmark(c.env).confirmOrder(c.get("user")!.id, parsed.data.itemIds);
    if (!result.ok) {
      const { error, itemId, balancePesewas } = result;
      return c.json({ error, itemId, balancePesewas }, STATUS[error]);
    }
    return c.json({ order: result.order }, 201);
  })
  /**
   * The student's open order today. If there is none and their last order
   * today expired, says when (F11): the app may have been closed at the time.
   */
  .get("/current", async (c) => {
    const userId = c.get("user")!.id;
    const order = await getHallmark(c.env).currentOrder(userId);
    if (order) return c.json({ order });
    const [last] = await c
      .get("db")
      .select({ status: schema.orders.status, expiredAt: schema.orders.expiredAt })
      .from(schema.orders)
      .where(and(eq(schema.orders.date, accraDate()), eq(schema.orders.userId, userId)))
      .orderBy(desc(schema.orders.ticket))
      .limit(1);
    return c.json(
      { error: "no_open_order", expiredAt: last?.status === "EXPIRED" ? last.expiredAt : null },
      404,
    );
  })
  /** Edit the items (S6): same PIN, same ticket, same place in the queue. */
  .patch("/current", async (c) => {
    const parsed = OrderBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const result = await getHallmark(c.env).editOrder(c.get("user")!.id, parsed.data.itemIds);
    if (!result.ok) {
      const { error, itemId, balancePesewas } = result;
      return c.json({ error, itemId, balancePesewas }, STATUS[error]);
    }
    return c.json({ order: result.order });
  })
  /** Cancel (S5b): portions go back and the order leaves the queue. Nothing was charged. */
  .delete("/current", async (c) => {
    const result = await getHallmark(c.env).cancelOrder(c.get("user")!.id);
    if (!result.ok) return c.json({ error: result.error }, STATUS[result.error]);
    return c.json({ ok: true });
  });

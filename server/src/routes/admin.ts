import {
  AdminMenuPatchBody,
  LiveNoticeBody,
  SettingsBody,
  TimingLogQuery,
  timingCsv,
  timingRows,
} from "@hungerbytes/core";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { getDb, schema } from "../db";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";
import { addDishFromForm } from "./dishForm";

/** Admin routes (A1). Every route here is behind requireRole("admin") (see index.ts). */
export const admin = new Hono<AppEnv>()
  // ---- Settings: they go to Hallmark and apply at once ----------------------
  .get("/settings", async (c) => c.json({ settings: await getHallmark(c.env).getSettings() }))
  .put("/settings", async (c) => {
    const parsed = SettingsBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", issues: parsed.error.issues.map((i) => i.path.join(".")) },
        400,
      );
    }
    return c.json({ settings: await getHallmark(c.env).updateSettings(parsed.data) });
  })

  // ---- Menu -----------------------------------------------------------------
  .get("/menu", async (c) => c.json({ items: await getHallmark(c.env).adminMenu() }))
  /** Add a dish with its photo, on sale from today: the same form as the kitchen's. */
  .post("/menu", addDishFromForm)
  /** Price, name, section, starting portions, or on/off. */
  .patch("/menu/:itemId", async (c) => {
    const parsed = AdminMenuPatchBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const items = await getHallmark(c.env).updateMenuItem(c.req.param("itemId"), parsed.data);
    if (!items) return c.json({ error: "unknown_item" }, 404);
    return c.json({ items });
  })

  // ---- Timing log export ----------------------------------------------------
  /** One row per order that day: when each step happened, and seconds at the counter. */
  .get("/timing-log.csv", async (c) => {
    const parsed = TimingLogQuery.safeParse({ date: c.req.query("date") });
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const { date } = parsed.data;
    const db = getDb(c.env.DB);
    const orders = await db
      .select({
        id: schema.orders.id,
        ticket: schema.orders.ticket,
        status: schema.orders.status,
        paymentMethod: schema.orders.paymentMethod,
        confirmedAt: schema.orders.confirmedAt,
        calledAt: schema.orders.calledAt,
      })
      .from(schema.orders)
      .where(eq(schema.orders.date, date));
    const log = orders.length
      ? await db
          .select({
            orderId: schema.timingLog.orderId,
            event: schema.timingLog.event,
            at: schema.timingLog.at,
          })
          .from(schema.timingLog)
          .where(
            inArray(
              schema.timingLog.orderId,
              orders.map((o) => o.id),
            ),
          )
      : [];
    return c.body(timingCsv(timingRows(orders, log)), 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="hungerbytes-timing-${date}.csv"`,
      "cache-control": "no-store",
    });
  })

  // ---- Live check (F4) ------------------------------------------------------
  /** Who is connected, and today's state as Hallmark sees it. */
  .get("/live", async (c) => {
    const hallmark = getHallmark(c.env);
    return c.json({
      connections: await hallmark.connections(),
      pushes: await hallmark.pushLog(),
      snapshot: await hallmark.snapshot(),
    });
  })
  /** Make Hallmark read today's orders and stock from D1 again (after a manual fix). */
  .post("/live/reload", async (c) => {
    const hallmark = getHallmark(c.env);
    await hallmark.reload();
    return c.json({ snapshot: await hallmark.snapshot() });
  })
  /** Send a notice to every connected screen. Used to test the live connection. */
  .post("/live/notice", async (c) => {
    const parsed = LiveNoticeBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const sent = await getHallmark(c.env).broadcast("all", { t: "notice", text: parsed.data.text });
    return c.json({ sent });
  });

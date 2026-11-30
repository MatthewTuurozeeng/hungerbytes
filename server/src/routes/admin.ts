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
import { todayCounts, usageEstimate } from "../admin/health";
import { accraDate, getDb, schema } from "../db";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";
import { addDishFromForm, savePhotoFromBody } from "./dishForm";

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
  /** Add a dish with its photo: the kitchen's form, and it can be added turned off. */
  .post("/menu", (c) => addDishFromForm(c, "admin"))
  /** A new photo for a dish, on or off. */
  .put("/menu/:itemId/photo", async (c) => {
    const failed = await savePhotoFromBody(c, c.req.param("itemId"));
    return failed ?? c.json({ items: await getHallmark(c.env).adminMenu() });
  })
  /** Price, name, section, starting portions, or on/off. */
  .patch("/menu/:itemId", async (c) => {
    const parsed = AdminMenuPatchBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const result = await getHallmark(c.env).updateMenuItem(c.req.param("itemId"), parsed.data);
    if (result.ok) return c.json({ items: result.items });
    if (result.error === "unknown_item") return c.json({ error: result.error }, 404);
    return c.json({ error: result.error, name: result.name, active: result.active }, 409);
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

  // ---- Health (F15) ---------------------------------------------------------
  /** Today's counts, errors, who is connected, and free-tier usage estimates. */
  .get("/health", async (c) => {
    const hallmark = getHallmark(c.env);
    const date = accraDate();
    // Each part on its own: when something is broken, the rest still shows, with what failed.
    const problems: string[] = [];
    const part = async <T>(name: string, read: () => Promise<T>): Promise<T | null> => {
      try {
        return await read();
      } catch (e) {
        // Drizzle wraps the database's own message ("no such table…") as the cause.
        const cause = e instanceof Error && e.cause instanceof Error ? e.cause : e;
        problems.push(
          `${name}: ${cause instanceof Error ? cause.message : String(cause)}`.slice(0, 240),
        );
        return null;
      }
    };
    const counts = await part("today", () => todayCounts(getDb(c.env.DB), date));
    const dbBytes = await part("database size", async () => {
      const probe = await c.env.DB.prepare("SELECT 1").run();
      return (probe.meta as { size_after?: number }).size_after ?? null;
    });
    const snapshot = await part("hallmark", () => hallmark.snapshot());
    return c.json({
      date,
      ok: problems.length === 0,
      problems,
      today: counts,
      open: snapshot && {
        waiting: snapshot.openOrders.filter((o) => o.status === "WAITING").length,
        called: snapshot.openOrders.filter((o) => o.status === "CALLED").length,
      },
      soldOut: snapshot?.stock.filter((s) => s.soldOut || s.left === 0).map((s) => s.id) ?? null,
      connections: await part("connections", () => hallmark.connections()),
      errors: await part("errors", () => hallmark.errorLog()),
      expiryAlarm: await part("expiry alarm", () => hallmark.expiryAlarm()),
      usage: counts && usageEstimate(counts.orders, dbBytes),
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

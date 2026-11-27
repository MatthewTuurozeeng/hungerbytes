import { LiveNoticeBody } from "@hungerbytes/core";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";

/** Admin routes. Every route here is behind requireRole("admin") (see index.ts). */
export const admin = new Hono<AppEnv>()
  /** Live connection check (F4): who is connected, and today's state as Hallmark sees it. */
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

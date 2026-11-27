import { PushSubscribeBody, PushUnsubscribeBody } from "@hungerbytes/core";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { schema } from "../db";
import type { AppEnv } from "../env";
import { isPushEndpoint, vapidFromEnv } from "../push/webpush";

/** Push subscriptions for the "come now" alert (F10). Students only (see index.ts). */
export const push = new Hono<AppEnv>()
  /** The public VAPID key browsers need to subscribe. */
  .get("/key", (c) => {
    const vapid = vapidFromEnv(c.env);
    if (!vapid) return c.json({ error: "push_not_configured" }, 503);
    return c.json({ publicKey: vapid.publicKey });
  })
  /** Save this browser's subscription for the signed-in student. */
  .post("/subscribe", async (c) => {
    const parsed = PushSubscribeBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const { endpoint, keys } = parsed.data;
    if (!isPushEndpoint(endpoint)) return c.json({ error: "not_a_push_service" }, 400);
    const userId = c.get("user")!.id;
    // One row per browser; a shared browser moves to whoever subscribed last.
    await c
      .get("db")
      .insert(schema.pushSubscriptions)
      .values({ endpoint, userId, p256dh: keys.p256dh, auth: keys.auth })
      .onConflictDoUpdate({
        target: schema.pushSubscriptions.endpoint,
        set: { userId, p256dh: keys.p256dh, auth: keys.auth },
      });
    return c.json({ ok: true }, 201);
  })
  /** Stop alerts on this browser. */
  .delete("/subscribe", async (c) => {
    const parsed = PushUnsubscribeBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    await c
      .get("db")
      .delete(schema.pushSubscriptions)
      .where(
        and(
          eq(schema.pushSubscriptions.endpoint, parsed.data.endpoint),
          eq(schema.pushSubscriptions.userId, c.get("user")!.id),
        ),
      );
    return c.json({ ok: true });
  });

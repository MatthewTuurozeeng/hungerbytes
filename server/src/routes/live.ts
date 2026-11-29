import { Hono } from "hono";
import type { AppEnv } from "../env";
import { LIVE_ROLE_HEADER, LIVE_USER_HEADER, getHallmark } from "../hallmark/Hallmark";

/**
 * GET /api/live: upgrade to a WebSocket and hand it to Hallmark, tagged with the
 * signed-in user's ID and role. Hallmark trusts these tags, so they are set here
 * from the session and never copied from the client's request.
 */
export const live = new Hono<AppEnv>().get("/", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "not_signed_in" }, 401);
  if (user.mustChangePassword) return c.json({ error: "must_change_password" }, 403);
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.json({ error: "expected_websocket" }, 426);
  }
  return getHallmark(c.env).fetch(
    new Request(c.req.url, {
      headers: {
        Upgrade: "websocket",
        [LIVE_USER_HEADER]: user.id,
        [LIVE_ROLE_HEADER]: user.role,
      },
    }),
  );
});

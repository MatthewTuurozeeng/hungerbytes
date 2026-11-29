import type { Role } from "@hungerbytes/core";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../env";

/**
 * The real protection (README section 5, layer 5). Whatever the browser shows,
 * a request from the wrong role gets 403 and a request with no session gets 401.
 */
export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "not_signed_in" }, 401);
    if (!roles.includes(user.role)) return c.json({ error: "forbidden" }, 403);
    if (user.mustChangePassword) return c.json({ error: "must_change_password" }, 403);
    await next();
  });

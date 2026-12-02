import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { secureHeaders } from "hono/secure-headers";
import type { AppEnv } from "../env";

/**
 * Browser-facing protections for every API answer (security review):
 * no sniffing, no framing, no referrer to other sites, HTTPS only. Static
 * files get the same, plus a Content-Security-Policy, from client/public/_headers.
 */
export const apiHeaders = () => {
  const secure = secureHeaders({
    xFrameOptions: "DENY",
    referrerPolicy: "strict-origin-when-cross-origin",
    crossOriginResourcePolicy: "same-origin",
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
    // JSON and images only: nothing here should ever run or be embedded.
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
  });
  return createMiddleware<AppEnv>(async (c, next) => {
    // The live socket's 101 answer comes from Hallmark and can't be changed
    // (it carries no page or data, so it needs none of these).
    if (c.req.header("Upgrade")?.toLowerCase() === "websocket") return next();
    return secure(c, next);
  });
};

/**
 * Only the app's own pages may change anything or open the live socket. A
 * browser always says which page sent a request (Origin); one from another
 * site is refused, even though SameSite cookies already keep it signed out.
 * Requests with no Origin (curl, the rush, tests) still need a session.
 */
export const sameOrigin = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    const changes = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
    const upgrade = c.req.header("Upgrade")?.toLowerCase() === "websocket";
    const origin = c.req.header("Origin");
    if ((changes || upgrade) && origin !== undefined && !fromHere(origin, c.req.url)) {
      return c.json({ error: "bad_origin" }, 403);
    }
    await next();
  });

/** The page that sent the request is on this site (a sandboxed frame or file says "null"). */
function fromHere(origin: string, url: string): boolean {
  try {
    return origin !== "null" && new URL(origin).host === new URL(url).host;
  } catch {
    return false;
  }
}

/** Dish photos (multipart) up to 1 MB; every other body is small JSON. */
export const PHOTO_BODY_LIMIT = 1024 * 1024;
export const JSON_BODY_LIMIT = 32 * 1024;

export const limitBody = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: (c) => c.json({ error: "too_large" }, 413),
  });

/** How long a 429 asks to wait: the limits count per minute. */
export const RETRY_AFTER_SEC = 60;

/**
 * Rate limits by role (README section 5), so a script can't use up the day's
 * requests and stop the app for everyone. Must run after session().
 *
 * - Logins: per IP address (generous: campus Wi-Fi shares addresses).
 * - Not signed in: per IP address.
 * - Students: per person, about ten times the busiest real use.
 * - Staff (counter, kitchen, admin): not limited. They are few and trusted, and
 *   must never be stopped in the middle of lunch.
 */
export const rateLimit = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (String(c.env.RATE_LIMIT) === "off") return next();
    const user = c.get("user");
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const login = c.req.method === "POST" && c.req.path === "/api/auth/login";

    let limiter: RateLimit | null = null;
    let key = `ip:${ip}`;
    if (login) limiter = c.env.LOGIN_LIMIT;
    else if (!user) limiter = c.env.ANON_LIMIT;
    else if (user.role === "student") [limiter, key] = [c.env.STUDENT_LIMIT, `user:${user.id}`];
    if (!limiter) return next();

    const { success } = await limiter.limit({ key });
    if (!success) {
      c.header("Retry-After", String(RETRY_AFTER_SEC));
      return c.json({ error: "too_many_requests", retryAfterSec: RETRY_AFTER_SEC }, 429);
    }
    await next();
  });

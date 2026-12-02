import { Hono } from "hono";
import type { AppEnv } from "./env";
import { getHallmark } from "./hallmark/Hallmark";
import {
  JSON_BODY_LIMIT,
  PHOTO_BODY_LIMIT,
  apiHeaders,
  limitBody,
  rateLimit,
  sameOrigin,
} from "./middleware/protect";
import { requireRole } from "./middleware/requireRole";
import { session } from "./middleware/session";
import { admin } from "./routes/admin";
import { auth } from "./routes/auth";
import { counter } from "./routes/counter";
import { health } from "./routes/health";
import { images } from "./routes/images";
import { kitchen } from "./routes/kitchen";
import { live } from "./routes/live";
import { me } from "./routes/me";
import { menu } from "./routes/menu";
import { orders } from "./routes/orders";
import { people } from "./routes/people";
import { push } from "./routes/push";

const app = new Hono<AppEnv>().basePath("/api");

app.use("*", apiHeaders());
app.use("*", sameOrigin());
// Photos are the only big bodies; everything else is a few hundred bytes of JSON.
app.use("/kitchen/menu", limitBody(PHOTO_BODY_LIMIT));
app.use("/kitchen/menu/*", limitBody(PHOTO_BODY_LIMIT));
app.use("/admin/menu", limitBody(PHOTO_BODY_LIMIT));
app.use("/admin/menu/*", limitBody(PHOTO_BODY_LIMIT));
app.use("*", async (c, next) => {
  const photo = /^\/api\/(kitchen|admin)\/menu($|\/)/.test(c.req.path);
  return photo ? next() : limitBody(JSON_BODY_LIMIT)(c, next);
});
app.use("*", session());
// After session(): a signed-in student is counted as themselves, not by address.
app.use("*", rateLimit());

// Every staff area is guarded as a whole, so a route added later under it
// can never be reached by the wrong role, even if its own guard is forgotten.
app.use("/counter/*", requireRole("counter"));
app.use("/kitchen/*", requireRole("kitchen"));
app.use("/admin/*", requireRole("admin"));
app.use("/me/*", requireRole("student"));
app.use("/orders", requireRole("student"));
app.use("/orders/*", requireRole("student"));
app.use("/push/*", requireRole("student"));
app.use("/menu/*", requireRole("student", "counter"));

app.route("/health", health);
app.route("/images", images);
app.route("/auth", auth);
app.route("/live", live);
app.route("/admin/people", people);
app.route("/admin", admin);
app.route("/counter", counter);
app.route("/kitchen", kitchen);
app.route("/me", me);
app.route("/menu", menu);
app.route("/orders", orders);
app.route("/push", push);

app.notFound((c) => c.json({ error: "not_found" }, 404));
app.onError((err, c) => {
  console.error(err);
  // Count it for /api/admin/health, without making the answer wait.
  const recorded = getHallmark(c.env)
    .recordError({
      at: new Date().toISOString(),
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      message: err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200),
    })
    .catch(() => undefined);
  try {
    c.executionCtx.waitUntil(recorded);
  } catch {
    // No execution context (tests): it still runs.
  }
  return c.json({ error: "server_error" }, 500);
});

// Requests outside /api never reach the Worker: Cloudflare serves them from ../client/dist
// (see "run_worker_first" in wrangler.jsonc).
export default app;

// The Durable Object class must be exported from the Worker's main module.
export { Hallmark } from "./hallmark/Hallmark";

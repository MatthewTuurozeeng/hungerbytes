import { Hono } from "hono";
import type { AppEnv } from "./env";
import { health } from "./routes/health";

const app = new Hono<AppEnv>().basePath("/api");

app.route("/health", health);

app.notFound((c) => c.json({ error: "not_found" }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "server_error" }, 500);
});

// Requests outside /api never reach the Worker: Cloudflare serves them from ../client/dist
// (see "run_worker_first" in wrangler.jsonc).
export default app;

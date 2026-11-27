import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { schema } from "../db";
import type { AppEnv } from "../env";

/**
 * Dish photos. Public (they're pictures of food) and cached for a year: the
 * URL carries the photo's version, so a new photo is always a new URL.
 */
export const images = new Hono<AppEnv>().get("/menu/:itemId", async (c) => {
  const [row] = await c
    .get("db")
    .select()
    .from(schema.menuImages)
    .where(eq(schema.menuImages.itemId, c.req.param("itemId")));
  if (!row) return c.json({ error: "not_found" }, 404);
  const bytes = Uint8Array.from(atob(row.data), (ch) => ch.charCodeAt(0));
  return new Response(bytes, {
    headers: {
      "content-type": row.contentType,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
});

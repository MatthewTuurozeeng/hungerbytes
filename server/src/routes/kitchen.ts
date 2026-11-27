import { KitchenDishBody, MAX_PHOTO_BYTES, PHOTO_TYPES, StockActionBody } from "@hungerbytes/core";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";

const STATUS = { unknown_item: 404, none_left: 409, nothing_to_undo: 409 } as const;

/** Kitchen routes (K1). Every route here is behind requireRole("kitchen") (see index.ts). */
export const kitchen = new Hono<AppEnv>()
  .get("/stock", async (c) => c.json({ items: await getHallmark(c.env).kitchenStock() }))
  /** Add a pan, −1, set an exact count, mark sold out, or undo. Everyone gets the new stock. */
  .post("/stock/:itemId", async (c) => {
    const parsed = StockActionBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const result = await getHallmark(c.env).kitchenAction(c.req.param("itemId"), parsed.data);
    if (!result.ok) return c.json({ error: result.error }, STATUS[result.error]);
    return c.json({ items: result.items });
  })
  /** Add a dish or drink to the menu, on sale from today. */
  .post("/menu", async (c) => {
    const parsed = KitchenDishBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", issues: parsed.error.issues.map((i) => i.message) },
        400,
      );
    }
    return c.json(await getHallmark(c.env).addDish(parsed.data), 201);
  })
  /** A new photo for a dish: the image itself as the body (JPEG, PNG or WebP). */
  .put("/menu/:itemId/photo", async (c) => {
    const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim();
    if (!(PHOTO_TYPES as readonly string[]).includes(type)) {
      return c.json({ error: "not_a_photo" }, 415);
    }
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length === 0 || !looksLike(type, bytes)) return c.json({ error: "not_a_photo" }, 415);
    if (bytes.length > MAX_PHOTO_BYTES) return c.json({ error: "photo_too_big" }, 413);
    const saved = await getHallmark(c.env).setPhoto(c.req.param("itemId"), type, toBase64(bytes));
    if (!saved) return c.json({ error: "unknown_item" }, 404);
    return c.json({ items: await getHallmark(c.env).kitchenStock() });
  });

/** The file really is what its content type says (checks the first bytes). */
function looksLike(type: string, b: Uint8Array): boolean {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (type === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === "image/png") return b[0] === 0x89 && ascii(1, 4) === "PNG";
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

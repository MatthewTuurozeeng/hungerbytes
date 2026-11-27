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
  /**
   * Add a dish or drink to the menu, on sale from today. A form (multipart)
   * with the dish's details and `photo`: every new dish comes with a picture
   * of the food, so students never see it without one.
   */
  .post("/menu", async (c) => {
    const form = await c.req.parseBody().catch(() => null);
    if (!form) return c.json({ error: "invalid_request" }, 400);
    const text = (key: string) => (typeof form[key] === "string" ? form[key] : undefined);
    const number = (key: string) => (text(key)?.trim() ? Number(text(key)) : undefined);
    const parsed = KitchenDishBody.safeParse({
      name: text("name"),
      description: text("description"),
      category: text("category"),
      pricePesewas: number("pricePesewas"),
      startingPortions: number("startingPortions"),
    });
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", issues: parsed.error.issues.map((i) => i.message) },
        400,
      );
    }
    const file = form.photo;
    if (!(file instanceof File) || file.size === 0) {
      return c.json({ error: "photo_required" }, 400);
    }
    const photo = checkPhoto(file.type, new Uint8Array(await file.arrayBuffer()));
    if (!photo.ok) return c.json({ error: photo.error }, photo.status);
    return c.json(await getHallmark(c.env).addDish(parsed.data, photo), 201);
  })
  /** A new photo for a dish: the image itself as the body (JPEG, PNG or WebP). */
  .put("/menu/:itemId/photo", async (c) => {
    const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim();
    const photo = checkPhoto(type, new Uint8Array(await c.req.arrayBuffer()));
    if (!photo.ok) return c.json({ error: photo.error }, photo.status);
    const saved = await getHallmark(c.env).setPhoto(
      c.req.param("itemId"),
      photo.contentType,
      photo.base64,
    );
    if (!saved) return c.json({ error: "unknown_item" }, 404);
    return c.json({ items: await getHallmark(c.env).kitchenStock() });
  });

/** A photo the menu can show: JPEG, PNG or WebP (checked by its first bytes), and small. */
function checkPhoto(
  type: string,
  bytes: Uint8Array,
):
  | { ok: true; contentType: string; base64: string }
  | { ok: false; error: "not_a_photo" | "photo_too_big"; status: 413 | 415 } {
  if (!(PHOTO_TYPES as readonly string[]).includes(type) || bytes.length === 0) {
    return { ok: false, error: "not_a_photo", status: 415 };
  }
  if (!looksLike(type, bytes)) return { ok: false, error: "not_a_photo", status: 415 };
  if (bytes.length > MAX_PHOTO_BYTES) return { ok: false, error: "photo_too_big", status: 413 };
  return { ok: true, contentType: type, base64: toBase64(bytes) };
}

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

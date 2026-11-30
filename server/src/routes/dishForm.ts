import { AdminDishBody, MAX_PHOTO_BYTES, PHOTO_TYPES } from "@hungerbytes/core";
import type { Context } from "hono";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";

/**
 * POST /kitchen/menu and POST /admin/menu: add a dish or drink, on sale from
 * today. A form (multipart) with the dish's details and `photo`: every new
 * dish comes with a picture of the food, so students never see it without one.
 * The admin can send `active=false` to add it turned off; the kitchen can't.
 */
export async function addDishFromForm(c: Context<AppEnv>, by: "kitchen" | "admin") {
  const form = await c.req.parseBody().catch(() => null);
  if (!form) return c.json({ error: "invalid_request" }, 400);
  const text = (key: string) => (typeof form[key] === "string" ? form[key] : undefined);
  const number = (key: string) => (text(key)?.trim() ? Number(text(key)) : undefined);
  /** "true" or "false"; anything else is left as it is, and refused. */
  const flag = (key: string) => ({ true: true, false: false })[text(key) ?? ""] ?? form[key];
  const parsed = AdminDishBody.safeParse({
    name: text("name"),
    description: text("description"),
    category: text("category"),
    pricePesewas: number("pricePesewas"),
    startingPortions: number("startingPortions"),
    active: by === "admin" ? flag("active") : undefined,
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
  const result = await getHallmark(c.env).addDish(parsed.data, photo);
  if (!result.ok) {
    return c.json({ error: result.error, name: result.name, active: result.active }, 409);
  }
  return c.json({ id: result.id, items: result.items }, 201);
}

/**
 * PUT …/menu/:itemId/photo: the image itself as the body (JPEG, PNG or WebP).
 * Null when it is saved, otherwise the error to answer with.
 */
export async function savePhotoFromBody(c: Context<AppEnv>, itemId: string) {
  const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim();
  const photo = checkPhoto(type, new Uint8Array(await c.req.arrayBuffer()));
  if (!photo.ok) return c.json({ error: photo.error }, photo.status);
  const saved = await getHallmark(c.env).setPhoto(itemId, photo.contentType, photo.base64);
  return saved ? null : c.json({ error: "unknown_item" }, 404);
}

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

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

import { StockActionBody } from "@hungerbytes/core";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";
import { addDishFromForm, checkPhoto } from "./dishForm";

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
  /** Add a dish or drink with its photo, on sale from today (see addDishFromForm). */
  .post("/menu", addDishFromForm)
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

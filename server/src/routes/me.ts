import { ItemIdParam, MAX_FAVOURITES, type Favourite } from "@hungerbytes/core";
import { and, asc, count, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { schema } from "../db";
import type { AppEnv } from "../env";
import { SimulatedMealPlan } from "../mealplan/SimulatedMealPlan";

const fav = schema.favourites;

/** The student's favourites, oldest first, with each dish's name (on today's menu or not). */
async function favouritesOf(c: Context<AppEnv>): Promise<Favourite[]> {
  return c
    .get("db")
    .select({ id: schema.menuItems.id, name: schema.menuItems.name })
    .from(fav)
    .innerJoin(schema.menuItems, eq(schema.menuItems.id, fav.itemId))
    .where(eq(fav.userId, c.get("user")!.id))
    .orderBy(asc(fav.createdAt), asc(schema.menuItems.sort));
}

/** The signed-in student's own data. Students only (see index.ts). */
export const me = new Hono<AppEnv>()
  /** Meal Plan balance in pesewas. The user comes from the session, never the request. */
  .get("/balance", async (c) => {
    const user = c.get("user")!;
    const balancePesewas = await new SimulatedMealPlan(c.get("db")).balance(user.id);
    if (balancePesewas === null) return c.json({ error: "no_meal_plan" }, 404);
    return c.json({ balancePesewas });
  })

  /** Favourite dishes, for quick access (S2, S3, S6). */
  .get("/favourites", async (c) => c.json({ favourites: await favouritesOf(c) }))

  /**
   * Star a dish. Any dish on the menu list, on or off today. Starring it again
   * changes nothing. Answers with the whole list.
   */
  .put("/favourites/:itemId", async (c) => {
    const parsed = ItemIdParam.safeParse({ itemId: c.req.param("itemId") });
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const db = c.get("db");
    const userId = c.get("user")!.id;
    const { itemId } = parsed.data;

    const [dish] = await db
      .select({ id: schema.menuItems.id })
      .from(schema.menuItems)
      .where(eq(schema.menuItems.id, itemId));
    if (!dish) return c.json({ error: "unknown_item" }, 404);

    const [had] = await db
      .select({ n: count() })
      .from(fav)
      .where(and(eq(fav.userId, userId), eq(fav.itemId, itemId)));
    if (!had?.n) {
      const [all] = await db.select({ n: count() }).from(fav).where(eq(fav.userId, userId));
      if ((all?.n ?? 0) >= MAX_FAVOURITES) {
        return c.json({ error: "too_many_favourites", max: MAX_FAVOURITES }, 409);
      }
      await db.insert(fav).values({ userId, itemId }).onConflictDoNothing();
    }
    return c.json({ favourites: await favouritesOf(c) });
  })

  /** Unstar a dish. Unstarring one that isn't a favourite changes nothing. */
  .delete("/favourites/:itemId", async (c) => {
    const parsed = ItemIdParam.safeParse({ itemId: c.req.param("itemId") });
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    await c
      .get("db")
      .delete(fav)
      .where(and(eq(fav.userId, c.get("user")!.id), eq(fav.itemId, parsed.data.itemId)));
    return c.json({ favourites: await favouritesOf(c) });
  });

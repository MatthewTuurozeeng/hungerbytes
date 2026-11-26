import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { schema } from "../db";
import type { AppEnv } from "../env";

/** The signed-in student's own data. Students only (see index.ts). */
export const me = new Hono<AppEnv>()
  /** Meal Plan balance in pesewas. The user comes from the session, never the request. */
  .get("/balance", async (c) => {
    const user = c.get("user")!;
    const [account] = await c
      .get("db")
      .select({ balancePesewas: schema.mealPlanAccounts.balancePesewas })
      .from(schema.mealPlanAccounts)
      .where(eq(schema.mealPlanAccounts.userId, user.id));
    if (!account) return c.json({ error: "no_meal_plan" }, 404);
    return c.json(account);
  });

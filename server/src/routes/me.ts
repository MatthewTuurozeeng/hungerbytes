import { Hono } from "hono";
import type { AppEnv } from "../env";
import { SimulatedMealPlan } from "../mealplan/SimulatedMealPlan";

/** The signed-in student's own data. Students only (see index.ts). */
export const me = new Hono<AppEnv>()
  /** Meal Plan balance in pesewas. The user comes from the session, never the request. */
  .get("/balance", async (c) => {
    const user = c.get("user")!;
    const balancePesewas = await new SimulatedMealPlan(c.get("db")).balance(user.id);
    if (balancePesewas === null) return c.json({ error: "no_meal_plan" }, 404);
    return c.json({ balancePesewas });
  });

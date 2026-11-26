import { eq, sql } from "drizzle-orm";
import { schema, type Db } from "../db";

/**
 * The Meal Plan, simulated in D1 (README section 1: everything runs without
 * any outside system). A real Meal Plan system would replace this class.
 *
 * A charge is two writes that belong in the same D1 batch as the order becoming
 * PAID, so `chargeStatements` returns them instead of running them. The unique
 * `order_id` on meal_plan_charges makes a second charge for the same order fail,
 * and the whole batch with it.
 */
export class SimulatedMealPlan {
  constructor(private db: Db) {}

  /** Balance in pesewas, or null if the student has no Meal Plan. */
  async balance(userId: string): Promise<number | null> {
    const [row] = await this.db
      .select({ balance: schema.mealPlanAccounts.balancePesewas })
      .from(schema.mealPlanAccounts)
      .where(eq(schema.mealPlanAccounts.userId, userId));
    return row?.balance ?? null;
  }

  /** Charge `amount` for `orderId`: the charge record, then the lower balance. */
  chargeStatements(userId: string, orderId: string, amount: number, at: string) {
    return [
      this.db.insert(schema.mealPlanCharges).values({
        id: crypto.randomUUID(),
        userId,
        orderId,
        amountPesewas: amount,
        createdAt: at,
      }),
      this.db
        .update(schema.mealPlanAccounts)
        .set({ balancePesewas: sql`${schema.mealPlanAccounts.balancePesewas} - ${amount}` })
        .where(eq(schema.mealPlanAccounts.userId, userId)),
    ] as const;
  }
}

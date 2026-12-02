import { DAILY_MEAL_PLAN_PESEWAS } from "@hungerbytes/core";
import { eq, sql } from "drizzle-orm";
import { accraDate, schema, type Db } from "../db";

const accounts = schema.mealPlanAccounts;

/**
 * What a student has on `date` (Accra): what is left of it, or the full daily
 * amount if they have not spent or been topped up that day. So everyone starts
 * each day at GH₵ 110.00 with no midnight job that could be missed.
 */
export const balanceOn = (date: string) =>
  sql<number>`CASE WHEN ${accounts.balanceDate} >= ${date} THEN ${accounts.balancePesewas} ELSE ${DAILY_MEAL_PLAN_PESEWAS} END`;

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

  /** Today's balance in pesewas, or null if the student has no Meal Plan. */
  async balance(userId: string): Promise<number | null> {
    const [row] = await this.db
      .select({ balance: balanceOn(accraDate()) })
      .from(accounts)
      .where(eq(accounts.userId, userId));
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
        .update(accounts)
        .set({
          balancePesewas: sql`${balanceOn(at.slice(0, 10))} - ${amount}`,
          balanceDate: at.slice(0, 10),
        })
        .where(eq(accounts.userId, userId)),
    ] as const;
  }

  /**
   * Give `amount` back for a refunded order, the same day it was charged. The
   * charge record stays as it was: the order says it was refunded.
   */
  refundStatement(userId: string, amount: number, at: string) {
    return this.db
      .update(accounts)
      .set({
        balancePesewas: sql`${balanceOn(at.slice(0, 10))} + ${amount}`,
        balanceDate: at.slice(0, 10),
      })
      .where(eq(accounts.userId, userId));
  }
}

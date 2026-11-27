/**
 * GET /api/admin/health (F15): today at a glance. Counts come from D1; free-tier
 * usage is an estimate from today's orders, using the per-order costs measured
 * for README section 13 (Cloudflare's dashboard has the exact numbers).
 */
import { sql } from "drizzle-orm";
import type { Db } from "../db";

/** Free-tier daily limits (README section 13). They reset at 00:00 UTC, midnight in Accra. */
export const FREE_TIER = {
  workerRequests: 100_000,
  durableObjectRequests: 100_000,
  d1RowsWritten: 100_000,
  d1RowsRead: 5_000_000,
  d1StorageBytes: 5 * 1024 ** 3,
} as const;

/**
 * What one order costs on average across a day (README section 13: ~8,000
 * requests and ~6,500 rows written at 800 orders). Includes logging in, the
 * menu, live updates, the counter and the coupon.
 */
export const PER_ORDER = {
  workerRequests: 10,
  durableObjectRequests: 10,
  d1RowsWritten: 8,
  d1RowsRead: 60,
} as const;

export interface UsageLine {
  used: number;
  limit: number;
  percent: number;
  estimate: boolean;
}

export function usageEstimate(
  orders: number,
  dbBytes: number | null,
): Record<keyof typeof FREE_TIER, UsageLine | null> {
  const line = (used: number, limit: number, estimate: boolean): UsageLine => ({
    used: Math.round(used),
    limit,
    percent: Math.round((used / limit) * 1000) / 10,
    estimate,
  });
  return {
    workerRequests: line(orders * PER_ORDER.workerRequests, FREE_TIER.workerRequests, true),
    durableObjectRequests: line(
      orders * PER_ORDER.durableObjectRequests,
      FREE_TIER.durableObjectRequests,
      true,
    ),
    d1RowsWritten: line(orders * PER_ORDER.d1RowsWritten, FREE_TIER.d1RowsWritten, true),
    d1RowsRead: line(orders * PER_ORDER.d1RowsRead, FREE_TIER.d1RowsRead, true),
    // The database's real size, as D1 reports it.
    d1StorageBytes: dbBytes === null ? null : line(dbBytes, FREE_TIER.d1StorageBytes, false),
  };
}

export interface TodayCounts {
  orders: number;
  byStatus: Record<string, number>;
  walkups: number;
  paidPesewas: { mealPlan: number; cash: number; momo: number };
  /** Charges, and the average seconds from the PIN typed to the coupon printed. */
  counter: { charged: number; averageSecondsAtCounter: number | null };
}

export async function todayCounts(db: Db, date: string): Promise<TodayCounts> {
  const rows = await db.all<{
    status: string;
    walkup: number;
    method: string | null;
    n: number;
    total: number;
    difference: number;
    difference_method: string | null;
  }>(sql`
    SELECT status, user_id IS NULL AS walkup, payment_method AS method,
           difference_method, COUNT(*) AS n,
           SUM(total_pesewas) AS total, SUM(difference_pesewas) AS difference
    FROM orders WHERE date = ${date}
    GROUP BY status, walkup, method, difference_method
  `);
  const byStatus: Record<string, number> = {};
  const paid = { mealPlan: 0, cash: 0, momo: 0 };
  let orders = 0;
  let walkups = 0;
  for (const r of rows) {
    orders += r.n;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + r.n;
    if (r.walkup) walkups += r.n;
    if (r.status !== "PAID" && r.status !== "COLLECTED") continue;
    if (r.method === "cash") paid.cash += r.total;
    else if (r.method === "momo") paid.momo += r.total;
    else {
      // A Meal Plan order whose balance was short: the rest was cash or MoMo.
      paid.mealPlan += r.total - r.difference;
      if (r.difference_method === "cash") paid.cash += r.difference;
      if (r.difference_method === "momo") paid.momo += r.difference;
    }
  }

  // Seconds at the counter: first PIN typed (or found, for a walk-up the charge) to printed.
  const [timing] = await db.all<{ charged: number; avg: number | null }>(sql`
    WITH t AS (
      SELECT l.order_id,
             MIN(CASE WHEN l.event IN ('pin_typed', 'found', 'charged') THEN l.at END) AS start,
             MIN(CASE WHEN l.event = 'printed' THEN l.at END) AS printed,
             MAX(l.event = 'charged') AS charged
      FROM timing_log l JOIN orders o ON o.id = l.order_id
      WHERE o.date = ${date}
      GROUP BY l.order_id
    )
    SELECT SUM(charged) AS charged,
           AVG(CASE WHEN printed IS NOT NULL
                    THEN (julianday(printed) - julianday(start)) * 86400 END) AS avg
    FROM t
  `);

  return {
    orders,
    byStatus,
    walkups,
    paidPesewas: paid,
    counter: {
      charged: timing?.charged ?? 0,
      averageSecondsAtCounter:
        timing?.avg === null || timing?.avg === undefined ? null : Math.round(timing.avg * 10) / 10,
    },
  };
}

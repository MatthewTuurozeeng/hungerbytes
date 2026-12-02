import type { IsoTime, OrderItem, OrderStatus, PaymentMethod, Pesewas } from "./types";
import { formatGhs } from "./balance";

/**
 * An order as its history shows it: the student's own (S8, S9) and the
 * counter's (C6). Prices are those the order was placed at.
 */
export interface HistoryOrder {
  id: string;
  /** Accra date, "YYYY-MM-DD". */
  date: string;
  ticket: number;
  status: OrderStatus;
  items: (OrderItem & { name: string })[];
  totalPesewas: Pesewas;
  confirmedAt: IsoTime;
  paidAt: IsoTime | null;
  cancelledAt: IsoTime | null;
  expiredAt: IsoTime | null;
  /** Refunded at the counter (C6); the money went back the way it came. */
  refundedAt: IsoTime | null;
  /** How it was paid; null until it is. */
  paymentMethod: PaymentMethod | null;
  /** Taken from the Meal Plan: the total, less any difference paid by cash or MoMo. */
  mealPlanPesewas: Pesewas;
  differencePesewas: Pesewas;
  differenceMethod: "cash" | "momo" | null;
}

/** On the counter's history: who it was for (null: a walk-up) and who charged it. */
export interface CounterHistoryOrder extends HistoryOrder {
  student: { name: string; studentId: string | null } | null;
  servedBy: string | null;
  /** Who refunded it, if it was. */
  refundedBy: string | null;
}

/** What the counter took in on a day, by how it was paid. */
export interface HistoryTotals {
  orders: number;
  totalPesewas: Pesewas;
  mealPlanPesewas: Pesewas;
  /** Whole orders paid in cash (walk-ups and students'), and Meal Plan differences in cash. */
  cashPesewas: Pesewas;
  momoPesewas: Pesewas;
  /** Refunded orders: not in the figures above. */
  refunds: number;
  refundedPesewas: Pesewas;
}

/** GET /counter/history: a day's paid orders, newest first, and its totals. */
export interface CounterHistory {
  date: string;
  orders: CounterHistoryOrder[];
  totals: HistoryTotals;
}

const METHOD: Record<PaymentMethod, string> = {
  meal_plan: "Meal Plan",
  cash: "Cash",
  momo: "MoMo",
};

/**
 * How an order was paid, in a few words: "Meal Plan", "Cash", "MoMo", or
 * "Meal Plan + Cash GH₵ 5.00" when the balance was too low (fix 13).
 * Null when it has not been paid.
 */
export function paymentLabel(
  o: Pick<HistoryOrder, "paymentMethod" | "differencePesewas" | "differenceMethod">,
): string | null {
  if (!o.paymentMethod) return null;
  const main = METHOD[o.paymentMethod];
  if (o.paymentMethod === "meal_plan" && o.differenceMethod && o.differencePesewas > 0) {
    return `${main} + ${METHOD[o.differenceMethod]} ${formatGhs(o.differencePesewas)}`;
  }
  return main;
}

/**
 * How an order was paid, line by line, for the coupon: one line when it was all
 * paid one way, and how much of each when the Meal Plan was topped up.
 */
export function paymentLines(
  o: Pick<
    HistoryOrder,
    "paymentMethod" | "mealPlanPesewas" | "differencePesewas" | "differenceMethod"
  >,
): string[] {
  if (!o.paymentMethod) return [];
  if (o.paymentMethod === "meal_plan" && o.differenceMethod && o.differencePesewas > 0) {
    const topUp = METHOD[o.differenceMethod];
    return [
      `Payment: Meal Plan + ${topUp} top-up`,
      `Meal Plan: ${formatGhs(o.mealPlanPesewas)}`,
      `${topUp} top-up: ${formatGhs(o.differencePesewas)}`,
    ];
  }
  return [`Payment: ${METHOD[o.paymentMethod]} (full amount)`];
}

/** Whether an order was paid at all, in part or whole, this way. For the counter's filter. */
export function paidWith(
  o: Pick<HistoryOrder, "paymentMethod" | "differenceMethod" | "differencePesewas">,
  method: PaymentMethod,
): boolean {
  return (
    o.paymentMethod === method ||
    (method !== "meal_plan" && o.differenceMethod === method && o.differencePesewas > 0)
  );
}

/**
 * What a refund gives back, line by line: the Meal Plan part goes back on the
 * Meal Plan; cash and MoMo are handed back by the counter. Shown before the
 * counter confirms (C6) and after.
 */
export function refundLines(
  o: Pick<
    HistoryOrder,
    "paymentMethod" | "totalPesewas" | "mealPlanPesewas" | "differencePesewas" | "differenceMethod"
  >,
): string[] {
  if (!o.paymentMethod) return [];
  if (o.paymentMethod === "cash") return [`Give back ${formatGhs(o.totalPesewas)} in cash`];
  if (o.paymentMethod === "momo") return [`Send back ${formatGhs(o.totalPesewas)} by MoMo`];
  const lines = [`${formatGhs(o.mealPlanPesewas)} goes back on the Meal Plan`];
  if (o.differenceMethod === "cash" && o.differencePesewas > 0) {
    lines.push(`Give back ${formatGhs(o.differencePesewas)} in cash`);
  }
  if (o.differenceMethod === "momo" && o.differencePesewas > 0) {
    lines.push(`Send back ${formatGhs(o.differencePesewas)} by MoMo`);
  }
  return lines;
}

/** The day's takings by method. Only paid orders count; refunds are counted apart. */
export function historyTotals(orders: readonly HistoryOrder[]): HistoryTotals {
  const t: HistoryTotals = {
    orders: 0,
    totalPesewas: 0,
    mealPlanPesewas: 0,
    cashPesewas: 0,
    momoPesewas: 0,
    refunds: 0,
    refundedPesewas: 0,
  };
  for (const o of orders) {
    if (!o.paymentMethod) continue;
    if (o.status === "REFUNDED") {
      t.refunds++;
      t.refundedPesewas += o.totalPesewas;
      continue;
    }
    t.orders++;
    t.totalPesewas += o.totalPesewas;
    if (o.paymentMethod === "meal_plan") {
      t.mealPlanPesewas += o.mealPlanPesewas;
      if (o.differenceMethod === "cash") t.cashPesewas += o.differencePesewas;
      if (o.differenceMethod === "momo") t.momoPesewas += o.differencePesewas;
    } else if (o.paymentMethod === "cash") t.cashPesewas += o.totalPesewas;
    else t.momoPesewas += o.totalPesewas;
  }
  return t;
}

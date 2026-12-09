import type { MenuItem, Pesewas } from "./types";

/** A cart line: the price of one portion, and how many (1 if not given). */
type Priced = Pick<MenuItem, "pricePesewas"> & { qty?: number };

export function cartTotal(cart: readonly Priced[]): Pesewas {
  return cart.reduce((sum, i) => sum + (i.qty ?? 1) * i.pricePesewas, 0);
}

/** Balance left after paying for the cart. Can be negative if the balance dropped since ordering. */
export function remaining(balance: Pesewas, cart: readonly Priced[]): Pesewas {
  return balance - cartTotal(cart);
}

/**
 * Can one more portion of this item be added without a top-up? When not, S3
 * and S6 still let it be added, saying how much would be paid by cash or MoMo.
 */
export function canAfford(balance: Pesewas, cart: readonly Priced[], item: Priced): boolean {
  return remaining(balance, cart) >= item.pricePesewas;
}

/** How to pay the part of an order the Meal Plan balance doesn't cover. */
export type TopUpMethod = "cash" | "momo";

/**
 * How a student's order would be paid: the Meal Plan takes what it can and the
 * rest (the top-up) is paid by cash or MoMo at the counter. GH₵ 10.00 left and
 * a GH₵ 15.00 chicken: Meal Plan 1000, top-up 500.
 */
export function splitPayment(
  balance: Pesewas,
  cart: readonly Priced[],
): { mealPlan: Pesewas; topUp: Pesewas } {
  const total = cartTotal(cart);
  const mealPlan = Math.min(total, Math.max(0, balance));
  return { mealPlan, topUp: total - mealPlan };
}

/** What adding this item would add to the top-up: 0 while the balance still covers it. */
export function topUpFor(balance: Pesewas, cart: readonly Priced[], item: Priced): Pesewas {
  return splitPayment(balance, [...cart, item]).topUp - splitPayment(balance, cart).topUp;
}

/** Can the whole cart be paid for? Checked at confirm, at edit and again at the counter. */
export function canAffordItems(balance: Pesewas, cart: readonly Priced[]): boolean {
  return remaining(balance, cart) >= 0;
}

/** 1500 → "GH₵ 15.00". Formatting only; never parse this back. */
export function formatGhs(p: Pesewas): string {
  const sign = p < 0 ? "−" : "";
  const abs = Math.abs(p);
  return `${sign}GH₵ ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * The balance chip once something is in the cart (fix 2): "GH₵ 15.00 left", or
 * "GH₵ 0.00 left · +GH₵ 5.00" when the rest is a top-up.
 */
export function leftLabel(balance: Pesewas, cart: readonly Priced[]): string {
  const { topUp } = splitPayment(balance, cart);
  const left = formatGhs(Math.max(0, remaining(balance, cart)));
  return topUp > 0 ? `${left} left · +${formatGhs(topUp)}` : `${left} left`;
}

/** "cash" → "Cash", "momo" → "MoMo". */
export const TOP_UP_LABEL: Record<TopUpMethod, string> = { cash: "Cash", momo: "MoMo" };

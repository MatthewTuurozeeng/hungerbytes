import type { ItemId, MenuItem, Pesewas } from "./types";

/** A cart line: the price of one portion, and how many (1 if not given). */
type Priced = Pick<MenuItem, "pricePesewas"> & { qty?: number };

export function cartTotal(cart: readonly Priced[]): Pesewas {
  return cart.reduce((sum, i) => sum + (i.qty ?? 1) * i.pricePesewas, 0);
}

/** Balance left after paying for the cart. Can be negative if the balance dropped since ordering. */
export function remaining(balance: Pesewas, cart: readonly Priced[]): Pesewas {
  return balance - cartTotal(cart);
}

/** Can one more portion of this item be added? Drives "Not enough balance" on S3 (fix 7). */
export function canAfford(balance: Pesewas, cart: readonly Priced[], item: Priced): boolean {
  return remaining(balance, cart) >= item.pricePesewas;
}

/** Can the whole cart be paid for? Checked at confirm, at edit and again at the counter. */
export function canAffordItems(balance: Pesewas, cart: readonly Priced[]): boolean {
  return remaining(balance, cart) >= 0;
}

/** Look up prices for a list of item IDs. Unknown IDs are left out. */
export function pricedItems(menu: readonly MenuItem[], ids: readonly ItemId[]): MenuItem[] {
  return ids.flatMap((id) => menu.filter((m) => m.id === id));
}

/** 1500 → "GH₵ 15.00". Formatting only; never parse this back. */
export function formatGhs(p: Pesewas): string {
  const sign = p < 0 ? "−" : "";
  const abs = Math.abs(p);
  return `${sign}GH₵ ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** The balance chip once something is in the cart (fix 2): "GH₵ 15.00 left". */
export function leftLabel(balance: Pesewas, cart: readonly Priced[]): string {
  return `${formatGhs(remaining(balance, cart))} left`;
}

import { diffItems } from "./order";
import type { ItemId, Result } from "./types";

export interface StockLevel {
  left: number;
  /** Set by the kitchen. An item is also unavailable when left is 0. */
  soldOut: boolean;
}

export type Stock = Readonly<Record<ItemId, StockLevel>>;

export type StockError = "sold_out" | "unknown_item";

export function isAvailable(level: StockLevel | undefined): boolean {
  return !!level && !level.soldOut && level.left > 0;
}

/** The kitchen's "Low" chip (fix 12). */
export const LOW_STOCK_AT = 5;
export function isLow(level: StockLevel): boolean {
  return !level.soldOut && level.left > 0 && level.left <= LOW_STOCK_AT;
}

/**
 * Take one portion of each item, all or nothing. Fails on the first item that is
 * sold out, at 0 or not on the menu, and reports which one.
 */
export function take(stock: Stock, items: readonly ItemId[]): Result<Stock, StockError> {
  const next: Record<ItemId, StockLevel> = { ...stock };
  for (const id of items) {
    const level = next[id];
    if (!level) return { ok: false, error: "unknown_item", itemId: id };
    if (!isAvailable(level)) return { ok: false, error: "sold_out", itemId: id };
    next[id] = { ...level, left: level.left - 1 };
  }
  return { ok: true, value: next };
}

/** Give one portion of each item back (cancel, expiry, removed in an edit). */
export function release(stock: Stock, items: readonly ItemId[]): Stock {
  const next: Record<ItemId, StockLevel> = { ...stock };
  for (const id of items) {
    const level = next[id];
    if (level) next[id] = { ...level, left: level.left + 1 };
  }
  return next;
}

/**
 * An edit in one step: give back removed items, then take added ones.
 * If an added item is unavailable, nothing changes.
 */
export function applyEdit(
  stock: Stock,
  before: readonly ItemId[],
  after: readonly ItemId[],
): Result<Stock, StockError> {
  const { removed, added } = diffItems(before, after);
  return take(release(stock, removed), added);
}

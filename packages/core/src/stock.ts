import { diffItems } from "./order";
import type { StockActionBody } from "./schemas";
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
 * Take one portion per entry (a portion list: see order.portions), all or nothing. Fails on the first item that is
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

/** Give one portion per entry back (cancel, expiry, removed in an edit). */
export function release(stock: Stock, items: readonly ItemId[]): Stock {
  const next: Record<ItemId, StockLevel> = { ...stock };
  for (const id of items) {
    const level = next[id];
    if (level) next[id] = { ...level, left: level.left + 1 };
  }
  return next;
}

/**
 * An edit in one step, on portion lists: give back removed portions, then take added ones.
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

/**
 * How to undo the kitchen's last change to an item (K1, fix 11). Counts are undone
 * as a difference, not by restoring the old number, so orders taken or released in
 * between are kept.
 */
export type KitchenUndo = { kind: "soldOut" } | { kind: "count"; delta: number };

export type KitchenError = "none_left" | "nothing_to_undo";

/**
 * Apply one kitchen action to an item: add a pan, take portions off, set an exact
 * count, mark sold out, or undo. `last` is how to undo the previous action, if any.
 * Returns the new level and how to undo this action (null after an undo).
 *
 * Undo on a sold-out item always brings it back, even if the last action is unknown.
 */
export function kitchenAction(
  level: StockLevel,
  action: StockActionBody,
  last: KitchenUndo | null,
): Result<{ level: StockLevel; undo: KitchenUndo | null }, KitchenError> {
  switch (action.action) {
    case "add":
      return count(level, level.left + action.amount);
    case "remove":
      if (level.left === 0) return { ok: false, error: "none_left" };
      return count(level, Math.max(0, level.left - action.amount));
    case "set":
      return count(level, action.count);
    case "soldOut":
      return { ok: true, value: { level: { ...level, soldOut: true }, undo: { kind: "soldOut" } } };
    case "undo":
      if (level.soldOut)
        return { ok: true, value: { level: { ...level, soldOut: false }, undo: null } };
      if (last?.kind === "count") {
        return {
          ok: true,
          value: { level: { ...level, left: Math.max(0, level.left - last.delta) }, undo: null },
        };
      }
      return { ok: false, error: "nothing_to_undo" };
  }
}

function count(
  level: StockLevel,
  left: number,
): { ok: true; value: { level: StockLevel; undo: KitchenUndo } } {
  return {
    ok: true,
    value: { level: { ...level, left }, undo: { kind: "count", delta: left - level.left } },
  };
}

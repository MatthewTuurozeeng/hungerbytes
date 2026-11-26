import type { ItemId, Order, OrderItem, OrderStatus, Result } from "./types";

/**
 * Allowed status moves (README section 6).
 *
 * WAITING → PAID is allowed on purpose: the counter serves by PIN, not by ticket,
 * so a student who reaches the counter before being called is still served.
 */
const MOVES: Record<OrderStatus, readonly OrderStatus[]> = {
  WAITING: ["CALLED", "PAID", "CANCELLED", "EXPIRED"],
  CALLED: ["PAID", "CANCELLED", "EXPIRED"],
  PAID: ["COLLECTED"],
  COLLECTED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export function canMove(from: OrderStatus, to: OrderStatus): boolean {
  return MOVES[from].includes(to);
}

/** In the queue: confirmed and not yet charged, cancelled or expired. */
export function isOpen(status: OrderStatus): boolean {
  return status === "WAITING" || status === "CALLED";
}

/** Students can edit or cancel until the order is charged. */
export const canEdit = isOpen;
export const canCancel = isOpen;

/** Statuses whose portions go back to stock. */
export function releasesStock(status: OrderStatus): boolean {
  return status === "CANCELLED" || status === "EXPIRED";
}

export function orderTotal(items: readonly OrderItem[]): number {
  return items.reduce((sum, i) => sum + i.pricePesewas, 0);
}

/** Which items an edit removes and which it adds. */
export function diffItems(
  before: readonly ItemId[],
  after: readonly ItemId[],
): { removed: ItemId[]; added: ItemId[] } {
  return {
    removed: before.filter((id) => !after.includes(id)),
    added: after.filter((id) => !before.includes(id)),
  };
}

/**
 * Replace an order's items. The PIN, ticket, status and times stay the same,
 * so the student keeps their place in the queue. Stock and balance are checked
 * by the caller (see stock.applyEdit and balance.canAffordItems).
 */
export function editOrder(
  order: Order,
  items: readonly OrderItem[],
): Result<Order, "not_editable" | "empty_order" | "duplicate_item"> {
  if (!canEdit(order.status)) return { ok: false, error: "not_editable" };
  if (items.length === 0) return { ok: false, error: "empty_order" };
  if (new Set(items.map((i) => i.itemId)).size !== items.length) {
    return { ok: false, error: "duplicate_item" };
  }
  return { ok: true, value: { ...order, items: [...items] } };
}

import {
  MAX_PER_ITEM,
  type ItemId,
  type Order,
  type OrderItem,
  type OrderStatus,
  type Result,
} from "./types";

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
  return items.reduce((sum, i) => sum + i.qty * i.pricePesewas, 0);
}

/** One entry per portion: 2 × fufu, 1 × egg → ["fufu", "fufu", "egg"]. Stock counts these. */
export function portions(items: readonly { itemId: ItemId; qty: number }[]): ItemId[] {
  return items.flatMap((i) => Array<ItemId>(i.qty).fill(i.itemId));
}

/**
 * Which portions an edit gives back and which it takes, as portion lists
 * (see `portions`): going from 1 to 3 fufu adds ["fufu", "fufu"].
 */
export function diffItems(
  before: readonly ItemId[],
  after: readonly ItemId[],
): { removed: ItemId[]; added: ItemId[] } {
  const count = (ids: readonly ItemId[]) => {
    const n = new Map<ItemId, number>();
    for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
    return n;
  };
  const was = count(before);
  const now = count(after);
  const removed: ItemId[] = [];
  const added: ItemId[] = [];
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const d = (now.get(id) ?? 0) - (was.get(id) ?? 0);
    (d < 0 ? removed : added).push(...Array<ItemId>(Math.abs(d)).fill(id));
  }
  return { removed, added };
}

/**
 * Replace an order's items. The PIN, ticket, status and times stay the same,
 * so the student keeps their place in the queue. Stock and balance are checked
 * by the caller (see stock.applyEdit and balance.canAffordItems).
 */
export function editOrder(
  order: Order,
  items: readonly OrderItem[],
): Result<Order, "not_editable" | "empty_order" | "duplicate_item" | "bad_quantity"> {
  if (!canEdit(order.status)) return { ok: false, error: "not_editable" };
  if (items.length === 0) return { ok: false, error: "empty_order" };
  if (new Set(items.map((i) => i.itemId)).size !== items.length) {
    return { ok: false, error: "duplicate_item" };
  }
  if (items.some((i) => !Number.isInteger(i.qty) || i.qty < 1 || i.qty > MAX_PER_ITEM)) {
    return { ok: false, error: "bad_quantity" };
  }
  return { ok: true, value: { ...order, items: [...items] } };
}

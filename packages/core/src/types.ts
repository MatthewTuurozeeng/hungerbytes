export const ROLES = ["student", "counter", "kitchen", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ORDER_STATUSES = [
  "WAITING",
  "CALLED",
  "PAID",
  "COLLECTED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ["meal_plan", "cash", "momo"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Money is always whole pesewas. GH₵ 15.00 = 1500. */
export type Pesewas = number;

/** Timestamps are UTC ISO strings, e.g. "2026-11-26T12:00:00.000Z". */
export type IsoTime = string;

export type ItemId = string;

export interface MenuItem {
  id: ItemId;
  name: string;
  pricePesewas: Pesewas;
}

/** One line of an order. Meal Plan orders are one portion per item. */
export interface OrderItem {
  itemId: ItemId;
  pricePesewas: Pesewas;
}

/** The parts of an order the rules need. The database row has more. */
export interface Order {
  id: string;
  /** Daily sequence number, 1, 2, 3… in confirmation order. Separate from the PIN. */
  ticket: number;
  /** Five digits, stored without the space: "48219". */
  pin: string;
  status: OrderStatus;
  items: OrderItem[];
  confirmedAt: IsoTime;
  calledAt: IsoTime | null;
}

/** Admin settings (A1). Keys match the `settings` table. */
export interface Settings {
  /** Start the virtual queue only when the estimated wait is over this. */
  queueTriggerMinutes: number;
  /** Send "come now" when this many people or fewer are ahead. */
  callAtPeopleLeft: number;
  /** Expire an unpaid order this long after it was confirmed. */
  holdMinutes: number;
  /** …or this long after the "come now" alert, whichever is earlier. */
  holdAfterCallMinutes: number;
  /** Service time per student until there are enough real charges to measure it. */
  defaultServiceSeconds: number;
}

export const DEFAULT_SETTINGS: Settings = {
  queueTriggerMinutes: 5,
  callAtPeopleLeft: 3,
  holdMinutes: 45,
  holdAfterCallMinutes: 15,
  defaultServiceSeconds: 30,
};

/** What a rule returns when it can fail for a reason the user should see. */
export type Result<T, E extends string = string> =
  { ok: true; value: T } | { ok: false; error: E; itemId?: ItemId };

export const ROLES = ["student", "counter", "kitchen", "admin"] as const;
/** Every student's Meal Plan for a day: GH₵ 110.00. What is not spent is not carried over. */
export const DAILY_MEAL_PLAN_PESEWAS = 110_00;

export type Role = (typeof ROLES)[number];

export const ORDER_STATUSES = [
  "WAITING",
  "CALLED",
  "PAID",
  "COLLECTED",
  "CANCELLED",
  "EXPIRED",
  /** Paid, then cancelled at the counter and the money given back. */
  "REFUNDED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ["meal_plan", "cash", "momo"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Money is always whole pesewas. GH₵ 15.00 = 1500. */
export type Pesewas = number;

/** Timestamps are UTC ISO strings, e.g. "2026-11-26T12:00:00.000Z". */
export type IsoTime = string;

export type ItemId = string;

/** Menu sections: Food, Sides & extras, Drinks. */
/** Menu sections, in menu order. Takeout is the paper bag and takeaway container a student can add. */
export const MENU_CATEGORIES = ["main", "side", "drink", "takeout"] as const;
export type MenuCategory = (typeof MENU_CATEGORIES)[number];

export interface MenuItem {
  id: ItemId;
  name: string;
  pricePesewas: Pesewas;
}

/**
 * One line of an order: a dish and how many portions of it (two balls of
 * fufu, three bottles of water). `pricePesewas` is for one portion.
 */
export interface OrderItem {
  itemId: ItemId;
  pricePesewas: Pesewas;
  qty: number;
}

/** What a student or the counter asks for: a dish and how many portions. */
export type OrderLine = Pick<OrderItem, "itemId" | "qty">;

/** The most portions of one item a student can put in an order; stock limits it too. */
export const MAX_PER_ITEM = 10;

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

/** GET /menu/today: one dish with what is left right now. */
export interface MenuTodayItem extends MenuItem {
  left: number;
  soldOut: boolean;
  category: MenuCategory;
  description: string;
  /** The kitchen's photo, or null: the app then draws an illustration. */
  imageUrl: string | null;
}

/** GET /menu/today. `counter` is the wait for someone ordering now (S2). */
export interface MenuToday {
  items: MenuTodayItem[];
  counter: {
    ahead: number;
    waitSec: number;
    queueTriggerMinutes: number;
    /** A counter screen is signed in and connected: someone is serving (F14). */
    open: boolean;
  };
}

/** The most dishes a student can keep as favourites. */
export const MAX_FAVOURITES = 30;

/**
 * A student's favourite dish (GET /me/favourites), oldest first. Every dish
 * they starred, on today's menu or not: one turned off stays a favourite and
 * comes back with the dish.
 */
export interface Favourite {
  id: ItemId;
  name: string;
}

/** GET /kitchen/stock and POST /kitchen/stock/:itemId (K1). */
export interface KitchenItem {
  id: ItemId;
  name: string;
  category: MenuCategory;
  pricePesewas: Pesewas;
  imageUrl: string | null;
  left: number;
  soldOut: boolean;
  /** The kitchen's last change to this item can be undone. */
  canUndo: boolean;
}

/** GET /admin/menu (A1): every dish, on or off. */
export interface AdminMenuItem {
  id: ItemId;
  name: string;
  description: string;
  category: MenuCategory;
  pricePesewas: Pesewas;
  /** Off: not on the menu, today or any day, until turned on again. */
  active: boolean;
  /** Portions each day starts with. */
  startingPortions: number;
  imageUrl: string | null;
}

/** The student's open order (S5): POST /orders and GET /orders/current. */
export interface CurrentOrder {
  id: string;
  ticket: number;
  /** Five digits, no space. Show with formatPin. */
  pin: string;
  status: OrderStatus;
  items: (OrderItem & { name: string })[];
  totalPesewas: Pesewas;
  confirmedAt: IsoTime;
  calledAt: IsoTime | null;
  /** Food is held until this time; unpaid after it, the order expires. */
  deadline: IsoTime;
  /** Open orders with a lower ticket, and the estimated wait for them. */
  ahead: number;
  waitSec: number;
  /** "We'll alert you when 3 people are left" (S7). */
  callAtPeopleLeft: number;
  /**
   * The student said they'll pay what the Meal Plan doesn't cover this way, at
   * the counter; null when the balance covers it (or they never had to say).
   */
  topUpMethod: "cash" | "momo" | null;
}

/** Why POST /orders was refused. */
export type ConfirmError =
  "has_open_order" | "unknown_item" | "sold_out" | "not_enough_balance" | "no_meal_plan";

/** An order as the counter sees it on C2: who, what, and the balance right now. */
export interface CounterOrder {
  id: string;
  ticket: number;
  pin: string;
  status: OrderStatus;
  student: { name: string; studentId: string | null };
  items: (OrderItem & { name: string })[];
  totalPesewas: Pesewas;
  /** Read at find time (the live re-check). */
  balancePesewas: Pesewas;
  /** How the student said they'd pay what the Meal Plan doesn't cover; C2 starts on it. */
  topUpMethod: "cash" | "momo" | null;
}

/** POST /counter/orders/:id/charge succeeded (C3). */
export interface ChargeReceipt {
  orderId: string;
  ticket: number;
  /** The student's ID, for the coupon; null for a walk-up. */
  studentId: string | null;
  items: (OrderItem & { name: string })[];
  /** A visitor's order (C4), not a student's. */
  walkup: boolean;
  /** cash or momo: the whole order was paid that way. Always so for a walk-up. */
  paymentMethod: PaymentMethod;
  totalPesewas: Pesewas;
  /** Taken from the Meal Plan. Less than the total if the difference was paid. */
  mealPlanPesewas: Pesewas;
  differencePesewas: Pesewas;
  differenceMethod: "cash" | "momo" | null;
  newBalancePesewas: Pesewas;
  paidAt: IsoTime;
}

/** POST /counter/orders/:id/refund succeeded (C6): what to give back, and how. */
export interface RefundReceipt {
  orderId: string;
  ticket: number;
  walkup: boolean;
  paymentMethod: PaymentMethod;
  totalPesewas: Pesewas;
  /** Put back on the student's Meal Plan. */
  mealPlanPesewas: Pesewas;
  /** Handed back by the counter: a top-up, or a whole order paid by cash or MoMo. */
  differencePesewas: Pesewas;
  differenceMethod: "cash" | "momo" | null;
  /** The portions went back on sale. */
  restocked: boolean;
  refundedAt: IsoTime;
}

/** Why the counter could not refund a paid order (C6). */
export type RefundError = "not_found" | "not_paid" | "already_refunded" | "not_today";

/** Why the counter could not find or charge an order (C5). */
export type CounterError =
  | "not_found"
  | "expired"
  | "already_paid"
  | "cancelled"
  | "refunded"
  | "balance_too_low"
  | "empty_order"
  | "not_in_order"
  | "no_meal_plan";

/** Why a walk-up order (C4) could not be taken. */
export type WalkupError = "sold_out" | "unknown_item";

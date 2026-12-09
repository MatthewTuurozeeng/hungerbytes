import { z } from "zod";
import {
  MAX_PER_ITEM,
  MENU_CATEGORIES,
  type IsoTime,
  type ItemId,
  type OrderItem,
  type OrderStatus,
  type Pesewas,
  type Role,
} from "./types";

/* Request bodies and params for every API route (README section 8). */

const itemId = z.string().min(1).max(64);
const pesewas = z.number().int().min(0).max(10_000_00);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

// Auth
export const LoginBody = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(256),
});

/** Order lines: each item once, with 1 to MAX_PER_ITEM portions. */
const orderLines = z
  .array(z.object({ itemId, qty: z.number().int().min(1).max(MAX_PER_ITEM) }))
  .min(1, "Add at least one item")
  .max(20)
  .refine(
    (lines) => new Set(lines.map((l) => l.itemId)).size === lines.length,
    "Each item is one line; set its quantity instead",
  );

/**
 * Student orders: POST /orders, PATCH /orders/current; and the counter's
 * PUT /counter/orders/:id/items. `items` gives each dish with its quantity.
 * The older `itemIds` (one portion each) is still read, for a phone running
 * the app as it was before quantities.
 */
export const OrderBody = z.union([
  z.object({
    items: orderLines,
    /**
     * The order costs more than the Meal Plan balance and the student will pay
     * the rest at the counter this way (a top-up). Without it, such an order is
     * refused with not_enough_balance, as before.
     */
    topUp: z.enum(["cash", "momo"]).optional(),
  }),
  z
    .object({ itemIds: z.array(itemId).max(20) })
    .transform(({ itemIds }) => ({ items: itemIds.map((id) => ({ itemId: id, qty: 1 })) }))
    .pipe(z.object({ items: orderLines, topUp: z.undefined().optional() })),
]);

// Counter
/** PUT/DELETE /me/favourites/:itemId. */
export const ItemIdParam = z.object({ itemId });

export const PinParam = z.object({
  pin: z
    .string()
    .transform((s) => s.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{5}$/, "PIN is 5 digits")),
});
export const NameSearchQuery = z.object({ name: z.string().trim().min(2).max(64) });
/** GET /counter/history?date=YYYY-MM-DD (Accra date); today when left out. */
export const CounterHistoryQuery = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
/** GET /orders/history?before=…: the student's orders confirmed before this time, newest first. */
export const StudentHistoryQuery = z.object({ before: z.iso.datetime().optional() });
/** GET /counter/orders/by-pin/:pin. `typedAt` is when the cashier typed the first digit. */
export const FindByPinQuery = z.object({ typedAt: z.iso.datetime().optional() });

/**
 * POST /counter/orders/:id/charge. The Meal Plan pays, unless the student pays
 * the whole order by cash or MoMo (`payAll`). When the balance is too low (fix
 * 13), the cashier can remove items, or take the difference by cash or MoMo.
 */
export const ChargeBody = z
  .object({
    removeItemIds: z.array(itemId).max(20).default([]),
    payDifference: z.enum(["cash", "momo"]).optional(),
    payAll: z.enum(["cash", "momo"]).optional(),
  })
  .refine((b) => !(b.payAll && b.payDifference), "Pay all of it or the difference, not both");

/**
 * C6 · Refund a paid order. `restock`: the food was not handed over (or came
 * back untouched), so its portions go back on sale.
 */
export const RefundBody = z.object({ restock: z.boolean().default(true) });

export const WalkupBody = z.object({
  items: z
    .array(z.object({ itemId, qty: z.number().int().min(1).max(20) }))
    .min(1)
    .max(20),
  paymentMethod: z.enum(["cash", "momo"]),
});

// Kitchen: POST /kitchen/stock/:itemId
export const StockActionBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), amount: z.number().int().min(1).max(500) }),
  z.object({ action: z.literal("remove"), amount: z.number().int().min(1).max(500) }),
  z.object({ action: z.literal("set"), count: z.number().int().min(0).max(1000) }),
  z.object({ action: z.literal("soldOut") }),
  z.object({ action: z.literal("undo") }),
]);

/** POST /kitchen/menu: the kitchen adds a dish or drink to the menu, on sale from today. */
export const KitchenDishBody = z.object({
  name: z.string().trim().min(2, "Give the dish a name").max(40),
  description: z.string().trim().max(60).default(""),
  category: z.enum(MENU_CATEGORIES),
  pricePesewas: pesewas.min(50, "Price is at least GH₵ 0.50"),
  startingPortions: z.number().int().min(0).max(1000),
});

/** POST /admin/menu: the same, but the admin can add a dish turned off, for another day. */
export const AdminDishBody = KitchenDishBody.extend({ active: z.boolean().default(true) });

/** A dish photo: JPEG, PNG or WebP, at most this many bytes (the app shrinks photos first). */
export const MAX_PHOTO_BYTES = 512 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

// Admin
export const SettingsBody = z.object({
  queueTriggerMinutes: z.number().int().min(0).max(60),
  callAtPeopleLeft: z.number().int().min(1).max(50),
  holdMinutes: z.number().int().min(5).max(240),
  holdAfterCallMinutes: z.number().int().min(1).max(120),
  defaultServiceSeconds: z.number().int().min(5).max(600),
});

/**
 * PATCH /admin/menu/:itemId (A1): change any of these. A price change applies to
 * new orders (open ones keep the price they were ordered at); starting portions
 * apply from the next day; turning a dish off takes it off today's menu.
 */
export const AdminMenuPatchBody = z
  .object({
    name: KitchenDishBody.shape.name,
    description: z.string().trim().max(60),
    category: z.enum(MENU_CATEGORIES),
    pricePesewas: KitchenDishBody.shape.pricePesewas,
    startingPortions: KitchenDishBody.shape.startingPortions,
    active: z.boolean(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, "Change at least one thing");

export const LiveNoticeBody = z.object({ text: z.string().trim().min(1).max(200) });

export const TimingLogQuery = z.object({ date: isoDate });

// Push
export const PushSubscribeBody = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});
export const PushUnsubscribeBody = z.object({ endpoint: z.url() });

export type LoginBody = z.infer<typeof LoginBody>;
export type OrderBody = z.infer<typeof OrderBody>;
export type WalkupBody = z.infer<typeof WalkupBody>;
export type ChargeBody = z.infer<typeof ChargeBody>;
export type RefundBody = z.infer<typeof RefundBody>;
export type StockActionBody = z.infer<typeof StockActionBody>;
export type KitchenDishBody = z.infer<typeof KitchenDishBody>;
export type AdminDishBody = z.infer<typeof AdminDishBody>;
export type SettingsBody = z.infer<typeof SettingsBody>;
export type AdminMenuPatchBody = z.infer<typeof AdminMenuPatchBody>;
export type PushSubscribeBody = z.infer<typeof PushSubscribeBody>;

/* Live messages, server → client over the WebSocket. */
export type Live =
  | {
      t: "order";
      status: OrderStatus;
      ahead: number;
      waitSec: number;
      deadline: IsoTime;
      /** Sent while the order is open: the counter may have changed them. */
      items?: (OrderItem & { name: string })[];
      totalPesewas?: Pesewas;
    } // student, own order
  | { t: "called"; pin: string; deadline: IsoTime } // student
  | { t: "stock"; items: { id: ItemId; left: number; soldOut: boolean }[] } // everyone
  | { t: "counter"; waiting: number; called: number } // counter, kitchen
  | { t: "queue"; ahead: number; waitSec: number; open: boolean } // students: the wait for someone ordering now, and whether the counter is open (S2)
  | { t: "menu" } // everyone: a dish was added or got a new photo; load the menu again
  | { t: "notice"; text: string }; // anyone; also the F4 test trigger

/** Who a live message goes to. */
export type LiveAudience = Role[] | "all";

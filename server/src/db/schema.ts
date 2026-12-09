/**
 * D1 tables (README section 7). Change this file, then `npm run db:generate -w server`
 * to write a migration. Never edit production tables by hand.
 *
 * Money is whole pesewas (integer). Times are UTC ISO strings (text).
 * `date` columns are the Accra calendar day, "YYYY-MM-DD".
 */
import {
  DAILY_MEAL_PLAN_PESEWAS,
  MENU_CATEGORIES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  ROLES,
  TIMING_EVENTS,
} from "@hungerbytes/core";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    username: text("username").notNull().unique(),
    displayName: text("display_name").notNull(),
    studentId: text("student_id"),
    role: text("role", { enum: ROLES }).notNull(),
    passwordHash: text("password_hash").notNull(),
    salt: text("salt").notNull(),
    createdAt: text("created_at").notNull().default(now),
    /** Has the password they were handed: they choose their own before anything else. */
    mustChangePassword: integer("must_change_password", { mode: "boolean" })
      .notNull()
      .default(false),
    /** When the admin turned the account off. It can't log in; its orders stay on record. */
    disabledAt: text("disabled_at"),
  },
  (t) => [uniqueIndex("users_student_id_idx").on(t.studentId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: text("expires_at").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/**
 * The simulated Meal Plan (MealPlanService). One row per student. The balance is
 * what is left of `balance_date`; on any later day it is the full daily amount
 * again (see SimulatedMealPlan, the only reader).
 */
export const mealPlanAccounts = sqliteTable("meal_plan_accounts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  balancePesewas: integer("balance_pesewas").notNull().default(DAILY_MEAL_PLAN_PESEWAS),
  balanceDate: text("balance_date")
    .notNull()
    .default(sql`(date('now'))`),
});

/** Money the admin added to a student's Meal Plan for that day, and which admin. */
export const mealPlanTopups = sqliteTable("meal_plan_topups", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  amountPesewas: integer("amount_pesewas").notNull(),
  adminUserId: text("admin_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: text("created_at").notNull().default(now),
});

/** The unique order_id makes charging an order twice impossible. */
export const mealPlanCharges = sqliteTable("meal_plan_charges", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  orderId: text("order_id")
    .notNull()
    .unique()
    .references(() => orders.id),
  amountPesewas: integer("amount_pesewas").notNull(),
  createdAt: text("created_at").notNull().default(now),
});

export const menuItems = sqliteTable("menu_items", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  pricePesewas: integer("price_pesewas").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  sort: integer("sort").notNull().default(0),
  /** Portions each day starts with (A1 menu management). */
  startingPortions: integer("starting_portions").notNull().default(30),
  /** Where it appears on the menu: Food, Sides & extras, Drinks or Takeout. */
  category: text("category", { enum: MENU_CATEGORIES }).notNull().default("main"),
  /** One short line under the name, e.g. "With grilled tilapia and pepper". */
  description: text("description").notNull().default(""),
  /** 0 = no photo yet (the app draws an illustration). Goes up with each new photo. */
  imageVersion: integer("image_version").notNull().default(0),
});

/** A photo of a dish, taken by the kitchen. Small JPEG/PNG/WebP, stored as base64. */
export const menuImages = sqliteTable("menu_images", {
  itemId: text("item_id")
    .primaryKey()
    .references(() => menuItems.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  data: text("data").notNull(),
  updatedAt: text("updated_at").notNull().default(now),
});

export const dailyStock = sqliteTable(
  "daily_stock",
  {
    date: text("date").notNull(),
    itemId: text("item_id")
      .notNull()
      .references(() => menuItems.id),
    portionsLeft: integer("portions_left").notNull(),
    soldOut: integer("sold_out", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.date, t.itemId] })],
);

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    date: text("date").notNull(),
    ticket: integer("ticket").notNull(),
    pin: text("pin").notNull(),
    /** Null for walk-up orders. */
    userId: text("user_id").references(() => users.id),
    status: text("status", { enum: ORDER_STATUSES }).notNull(),
    totalPesewas: integer("total_pesewas").notNull(),
    confirmedAt: text("confirmed_at").notNull(),
    calledAt: text("called_at"),
    paidAt: text("paid_at"),
    cancelledAt: text("cancelled_at"),
    expiredAt: text("expired_at"),
    /** Refunded at the counter (C6): status REFUNDED, the money given back. */
    refundedAt: text("refunded_at"),
    /** A student's order says meal_plan until it is paid; the counter may take it all in cash or MoMo. */
    paymentMethod: text("payment_method", { enum: PAYMENT_METHODS }),
    /**
     * When the Meal Plan balance was too low at the counter (fix 13), the rest
     * was paid by cash or mobile money: how much, and how.
     */
    differencePesewas: integer("difference_pesewas").notNull().default(0),
    differenceMethod: text("difference_method", { enum: ["cash", "momo"] }),
    /**
     * Ordered for more than the Meal Plan balance: how the student said they'd
     * pay the rest at the counter (S4, S6). What was actually taken is
     * differenceMethod, set when the order is charged.
     */
    topUpMethod: text("top_up_method", { enum: ["cash", "momo"] }),
  },
  (t) => [
    // A PIN and a ticket are each unique within a day. These also serve PIN lookups.
    uniqueIndex("orders_date_pin_uq").on(t.date, t.pin),
    uniqueIndex("orders_date_ticket_uq").on(t.date, t.ticket),
    index("orders_date_status_idx").on(t.date, t.status),
    index("orders_user_date_idx").on(t.userId, t.date),
  ],
);

export const orderItems = sqliteTable(
  "order_items",
  {
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => menuItems.id),
    /** Always 1 for Meal Plan orders; walk-ups can buy more. */
    qty: integer("qty").notNull().default(1),
    pricePesewas: integer("price_pesewas").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.itemId] })],
);

/**
 * A student's favourite dishes, for quick access on S2, S3 and S6. Kept while a
 * dish is turned off, so it comes back when the dish does.
 */
export const favourites = sqliteTable(
  "favourites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
);

/** Admin settings as key/value. Keys are the fields of core's `Settings`. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    endpoint: text("endpoint").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("push_user_idx").on(t.userId)],
);

export const timingLog = sqliteTable(
  "timing_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id),
    event: text("event", { enum: TIMING_EVENTS }).notNull(),
    at: text("at").notNull(),
    counterUserId: text("counter_user_id").references(() => users.id),
  },
  (t) => [index("timing_order_idx").on(t.orderId), index("timing_at_idx").on(t.at)],
);

/** Failed logins per username, for the "too many attempts" lock (F3). */
export const loginAttempts = sqliteTable("login_attempts", {
  username: text("username").primaryKey(),
  failures: integer("failures").notNull().default(0),
  lockedUntil: text("locked_until"),
});

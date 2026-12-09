/**
 * Hallmark: the one live coordinator (README sections 2 and 6).
 *
 * There is exactly one instance (see getHallmark). Cloudflare runs its methods one
 * at a time, so later features can change orders and stock here without two
 * requests racing for the last portion or the same PIN.
 *
 * F4 gives it:
 *  - today's state, loaded from D1 on start and whenever the day changes
 *    (today's stock rows are created from the menu if they do not exist yet)
 *  - WebSocket connections via the Hibernation API: sockets stay open while the
 *    object sleeps, so an idle cafeteria costs nothing
 *  - broadcast(audience, message) and sendToUser(userId, message)
 *
 * F5 adds today's menu (names, prices, portions left), the wait for someone
 * ordering now, and the kitchen's stock actions with undo. Every stock change
 * is written to D1 first, then broadcast to everyone as a `stock` message.
 *
 * F6 adds confirming an order: balance and stock are checked again here, the
 * portions are taken, and the order gets a ticket, a PIN and a start status.
 *
 * F11 adds expiry: one Durable Object alarm for the earliest deadline among
 * open orders. When it fires, unpaid orders past their deadline expire, their
 * portions go back, and the queue moves up (which may call the next students).
 *
 * F13 adds the admin's settings, which apply at once, and menu changes.
 *
 * Every change runs inside `exclusive`, one at a time. Cloudflare does not hold
 * other requests while a method waits on D1, so without it two confirms could
 * both see the last chicken.
 */
import {
  SIGNED_OUT_CODE,
  DEFAULT_SETTINGS,
  ORDER_STATUSES,
  type AdminMenuItem,
  type AdminMenuPatchBody,
  applyEdit,
  canAffordItems,
  canMove,
  deadlineFor,
  diffItems,
  editOrder as editOrderRule,
  estimatedWaitSeconds,
  generatePin,
  isExpired,
  isOpen,
  kitchenAction,
  nextDeadline,
  orderTotal,
  portions,
  peopleAhead,
  release,
  serviceSeconds,
  startStatus,
  take,
  whoToCall,
  type ChargeBody,
  type ChargeReceipt,
  type ConfirmError,
  type CounterError,
  type CurrentOrder,
  type AdminDishBody,
  dishKey,
  type KitchenError,
  type KitchenItem,
  type KitchenUndo,
  type Live,
  type LiveAudience,
  type MenuCategory,
  type MenuToday,
  type OrderItem,
  type OrderLine,
  type RefundBody,
  type RefundError,
  type TopUpMethod,
  type RefundReceipt,
  type Role,
  type Settings,
  type Stock,
  type StockActionBody,
  type WalkupBody,
  type WalkupError,
} from "@hungerbytes/core";
import { DurableObject } from "cloudflare:workers";
import { and, eq, inArray, sql } from "drizzle-orm";
import { accraDate, getDb, schema, type Db } from "../db";
import { SimulatedMealPlan } from "../mealplan/SimulatedMealPlan";
import { sendPush, vapidFromEnv } from "../push/webpush";

/** Tags and attachment carried by every socket, so they survive hibernation. */
interface SocketInfo {
  userId: string;
  role: Role;
}

export interface StockEntry {
  id: string;
  left: number;
  soldOut: boolean;
}

export interface OpenOrder {
  id: string;
  ticket: number;
  pin: string;
  userId: string | null;
  status: (typeof ORDER_STATUSES)[number];
  confirmedAt: string;
  calledAt: string | null;
  items: OrderItem[];
  /** How the student will pay what the Meal Plan doesn't cover; null if it covers it all. */
  topUpMethod: TopUpMethod | null;
}

/** Internal headers the Worker sets after checking the session. Never trusted from outside. */
export const LIVE_USER_HEADER = "x-hb-user";
export const LIVE_ROLE_HEADER = "x-hb-role";

/** Kitchen undo per item, kept in Durable Object storage so it survives hibernation. */
const UNDO_KEY = "kitchenUndo";
interface UndoStore {
  date: string;
  byItem: Record<string, KitchenUndo>;
}

interface MenuEntry {
  name: string;
  pricePesewas: number;
  category: MenuCategory;
  description: string;
  imageVersion: number;
  sort: number;
}

export interface PushLogEntry {
  userId: string;
  /** e.g. "fcm.googleapis.com" */
  service: string;
  /** The push service's HTTP status: 201 sent; 404/410 gone (deleted); 0 network error. */
  status: number;
  at: string;
}

export type ConfirmResult =
  | { ok: true; order: CurrentOrder }
  | { ok: false; error: ConfirmError; itemId?: string; balancePesewas?: number };

type NoOrderError = "no_open_order" | "already_paid";

export type EditResult =
  | { ok: true; order: CurrentOrder }
  | {
      ok: false;
      error:
        | NoOrderError
        | "not_editable"
        | "unknown_item"
        | "sold_out"
        | "not_enough_balance"
        | "no_meal_plan";
      itemId?: string;
      balancePesewas?: number;
    };

/** The counter changed an order's items (C2 · Edit order). */
export type CounterEditResult =
  | { ok: true }
  | {
      ok: false;
      error: CounterError | "not_editable" | "unknown_item" | "sold_out";
      itemId?: string;
      paidAt?: string | null;
      expiredAt?: string | null;
    };

export type ChargeResult =
  | { ok: true; receipt: ChargeReceipt }
  | {
      ok: false;
      error: CounterError;
      itemId?: string;
      paidAt?: string | null;
      expiredAt?: string | null;
      balancePesewas?: number;
      totalPesewas?: number;
    };

export type WalkupResult =
  | { ok: true; receipt: ChargeReceipt }
  | { ok: false; error: WalkupError; itemId: string; left?: number };

export type CancelResult = { ok: true } | { ok: false; error: NoOrderError };

/** The counter cancelled an unpaid order for the student at the desk (C2). */
export type CounterCancelResult =
  | { ok: true; ticket: number }
  | { ok: false; error: CounterError; paidAt?: string | null; expiredAt?: string | null };

export type RefundResult =
  | { ok: true; receipt: RefundReceipt }
  | { ok: false; error: RefundError; refundedAt?: string | null };

/** Another dish, on or off, already has this name. */
type NameTaken = { ok: false; error: "name_taken"; name: string; active: boolean };
export type AddDishResult = { ok: true; id: string; items: KitchenItem[] } | NameTaken;
export type UpdateDishResult =
  { ok: true; items: AdminMenuItem[] } | { ok: false; error: "unknown_item" } | NameTaken;

export type KitchenActionResult =
  { ok: true; items: KitchenItem[] } | { ok: false; error: KitchenError | "unknown_item" };

/** A server error as /api/admin/health shows it. */
export interface ErrorEntry {
  at: string;
  method: string;
  path: string;
  message: string;
}
interface ErrorLog {
  date: string;
  count: number;
  recent: ErrorEntry[];
}
const ERRORS_KEY = "errors";
const MAX_RECENT_ERRORS = 20;

const HEARTBEAT_PING = "ping";
const HEARTBEAT_PONG = "pong";

export class Hallmark extends DurableObject<Env> {
  private db: Db;
  private mealPlan: SimulatedMealPlan;
  private date = "";
  private stock = new Map<string, StockEntry>();
  private menu = new Map<string, MenuEntry>();
  /** Every dish's name, on or off: an open order can hold a dish since turned off. */
  private names = new Map<string, string>();
  private openOrders = new Map<string, OpenOrder>();
  private settings: Settings = DEFAULT_SETTINGS;
  /** When today's orders were charged, for the measured service time. */
  private chargeTimes: string[] = [];
  /** Every PIN given out today (any status), so none is given twice. */
  private usedPins = new Set<string>();
  private lastTicket = 0;
  /** The tail of the queue of changes; see exclusive(). */
  private lock: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = getDb(env.DB);
    this.mealPlan = new SimulatedMealPlan(this.db);
    // Answer heartbeats without waking the object (free, and keeps idle costs at zero).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT_PING, HEARTBEAT_PONG));
    ctx.blockConcurrencyWhile(async () => {
      await this.loadDay(accraDate());
      await this.scheduleExpiry();
    });
  }

  /** Load today's stock and open orders from D1. Creates today's stock from the menu if missing. */
  private async loadDay(date: string): Promise<void> {
    // An order still open from an earlier day can't be collected any more.
    await this.db
      .update(schema.orders)
      .set({ status: "EXPIRED", expiredAt: new Date().toISOString() })
      .where(
        and(
          sql`${schema.orders.date} < ${date}`,
          inArray(schema.orders.status, ["WAITING", "CALLED"]),
        ),
      );
    await this.db.run(sql`
      INSERT OR IGNORE INTO daily_stock (date, item_id, portions_left, sold_out)
      SELECT ${date}, id, starting_portions, 0 FROM menu_items WHERE active = 1
    `);

    const stockRows = await this.db
      .select({
        id: schema.dailyStock.itemId,
        left: schema.dailyStock.portionsLeft,
        soldOut: schema.dailyStock.soldOut,
        name: schema.menuItems.name,
        pricePesewas: schema.menuItems.pricePesewas,
        category: schema.menuItems.category,
        description: schema.menuItems.description,
        imageVersion: schema.menuItems.imageVersion,
        sort: schema.menuItems.sort,
      })
      .from(schema.dailyStock)
      .innerJoin(schema.menuItems, eq(schema.menuItems.id, schema.dailyStock.itemId))
      .where(and(eq(schema.dailyStock.date, date), eq(schema.menuItems.active, true)))
      .orderBy(schema.menuItems.sort);

    const todaysOrders = await this.db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.date, date));
    const orderRows = todaysOrders.filter((o) => isOpen(o.status));
    const settingRows = await this.db.select().from(schema.settings);
    const nameRows = await this.db
      .select({ id: schema.menuItems.id, name: schema.menuItems.name })
      .from(schema.menuItems);
    const itemRows = orderRows.length
      ? await this.db
          .select({
            orderId: schema.orderItems.orderId,
            itemId: schema.orderItems.itemId,
            pricePesewas: schema.orderItems.pricePesewas,
            qty: schema.orderItems.qty,
          })
          .from(schema.orderItems)
          .where(
            inArray(
              schema.orderItems.orderId,
              orderRows.map((o) => o.id),
            ),
          )
      : [];

    this.date = date;
    this.stock = new Map(
      stockRows.map((s) => [s.id, { id: s.id, left: s.left, soldOut: s.soldOut }]),
    );
    this.menu = new Map(
      stockRows.map((s) => [
        s.id,
        {
          name: s.name,
          pricePesewas: s.pricePesewas,
          category: s.category,
          description: s.description,
          imageVersion: s.imageVersion,
          sort: s.sort,
        },
      ]),
    );
    this.names = new Map(nameRows.map((r) => [r.id, r.name]));
    this.chargeTimes = todaysOrders.flatMap((o) => (o.paidAt ? [o.paidAt] : []));
    this.usedPins = new Set(todaysOrders.map((o) => o.pin));
    this.lastTicket = Math.max(0, ...todaysOrders.map((o) => o.ticket));
    this.settings = parseSettings(settingRows);
    this.openOrders = new Map(
      orderRows.map((o) => [
        o.id,
        {
          id: o.id,
          ticket: o.ticket,
          pin: o.pin,
          userId: o.userId,
          status: o.status,
          confirmedAt: o.confirmedAt,
          calledAt: o.calledAt,
          topUpMethod: o.topUpMethod,
          items: itemRows
            .filter((i) => i.orderId === o.id)
            .map((i) => ({ itemId: i.itemId, pricePesewas: i.pricePesewas, qty: i.qty })),
        },
      ]),
    );
  }

  /**
   * Run a change to today's state on its own: the next one starts only when this
   * one has finished, including its writes to D1.
   */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  /** Call at the start of every method: after midnight, today's state is a new day. */
  private async ensureToday(): Promise<void> {
    const today = accraDate();
    if (today !== this.date) await this.loadDay(today);
  }

  // ---- WebSockets -----------------------------------------------------------

  /** Only reached from the /api/live route, which has already checked the session. */
  override async fetch(request: Request): Promise<Response> {
    await this.ensureToday();
    const userId = request.headers.get(LIVE_USER_HEADER);
    const role = request.headers.get(LIVE_ROLE_HEADER) as Role | null;
    if (request.headers.get("Upgrade") !== "websocket" || !userId || !role) {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [`user:${userId}`, `role:${role}`]);
    server.serializeAttachment({ userId, role } satisfies SocketInfo);

    // Everyone gets today's stock straight away, so screens are right on (re)connect.
    server.send(JSON.stringify(this.stockMessage()));
    // The first counter screen to connect opens the counter for students (S2).
    if (role === "counter" && this.ctx.getWebSockets("role:counter").length === 1) {
      await this.broadcast(["student"], this.queueMessage());
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  /** Clients only send heartbeats, which the auto-response handles. Ignore anything else. */
  override async webSocketMessage(): Promise<void> {}

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, "closing");
    } catch {
      // Already closed.
    }
    // The last counter screen has gone: students see the counter closed.
    const info = ws.deserializeAttachment() as SocketInfo | null;
    if (info?.role === "counter" && !this.counterOpen(ws)) {
      await this.broadcast(["student"], this.queueMessage());
    }
  }

  /** Someone is serving: a counter screen is connected (other than `leaving`). */
  private counterOpen(leaving?: WebSocket): boolean {
    return this.ctx.getWebSockets("role:counter").some((ws) => ws !== leaving);
  }

  /** For students (S2): the wait if they order now, and whether the counter is open. */
  private queueMessage(): Live {
    return { t: "queue", ...this.waitNow(), open: this.counterOpen() };
  }

  override async webSocketError(): Promise<void> {}

  private send(sockets: WebSocket[], message: Live): number {
    const data = JSON.stringify(message);
    let sent = 0;
    for (const ws of sockets) {
      try {
        ws.send(data);
        sent++;
      } catch {
        // The socket closed between listing and sending; webSocketClose tidies it up.
      }
    }
    return sent;
  }

  /** Send to every connected user with one of these roles, or to everyone. Returns how many sockets. */
  async broadcast(audience: LiveAudience, message: Live): Promise<number> {
    const sockets =
      audience === "all"
        ? this.ctx.getWebSockets()
        : audience.flatMap((role) => this.ctx.getWebSockets(`role:${role}`));
    return this.send(sockets, message);
  }

  /** Send to every open tab or device of one user. Returns how many sockets. */
  async sendToUser(userId: string, message: Live): Promise<number> {
    return this.send(this.ctx.getWebSockets(`user:${userId}`), message);
  }

  /** Close every screen of one user: their account is off, or has a new password. */
  async disconnectUser(userId: string): Promise<void> {
    for (const ws of this.ctx.getWebSockets(`user:${userId}`))
      ws.close(SIGNED_OUT_CODE, "signed out");
  }

  /** How many sockets are connected, by role. For health checks and tests. */
  async connections(): Promise<Record<Role, number>> {
    const count = (role: Role) => this.ctx.getWebSockets(`role:${role}`).length;
    return {
      student: count("student"),
      counter: count("counter"),
      kitchen: count("kitchen"),
      admin: count("admin"),
    };
  }

  // ---- Today's state --------------------------------------------------------

  private stockMessage(): Live {
    return { t: "stock", items: [...this.stock.values()] };
  }

  /**
   * Read today's state from D1 again and send everyone the stock. For after a
   * manual fix to the database or a restore from backup, and for e2e tests.
   */
  async reload(): Promise<void> {
    await this.exclusive(async () => {
      await this.loadDay(accraDate());
      await this.scheduleExpiry();
    });
    await this.broadcast("all", this.stockMessage());
  }

  /** Today's date, stock and open orders, as Hallmark sees them. */
  async snapshot(): Promise<{ date: string; stock: StockEntry[]; openOrders: OpenOrder[] }> {
    await this.ensureToday();
    return {
      date: this.date,
      stock: [...this.stock.values()],
      openOrders: [...this.openOrders.values()].sort((a, b) => a.ticket - b.ticket),
    };
  }

  // ---- Menu and kitchen stock (F5) ------------------------------------------

  /** Seconds per student at the counter right now. */
  private serviceSec(): number {
    return serviceSeconds(this.chargeTimes, this.settings.defaultServiceSeconds);
  }

  /** Today's menu with portions left, and the wait for someone ordering now (S2, S3). */
  async menuToday(): Promise<MenuToday> {
    await this.ensureToday();
    return {
      items: [...this.stock.values()].map((s) => {
        const { name, pricePesewas, category, description, imageVersion } = this.menu.get(s.id)!;
        return {
          ...s,
          name,
          pricePesewas,
          category,
          description,
          imageUrl: imageUrl(s.id, imageVersion),
        };
      }),
      counter: {
        ...this.waitNow(),
        queueTriggerMinutes: this.settings.queueTriggerMinutes,
        open: this.counterOpen(),
      },
    };
  }

  private undoStore(): UndoStore {
    const stored = this.ctx.storage.kv.get<UndoStore>(UNDO_KEY);
    return stored?.date === this.date ? stored : { date: this.date, byItem: {} };
  }

  /** The kitchen's view (K1): every item with its count and whether it can be undone. */
  async kitchenStock(): Promise<KitchenItem[]> {
    await this.ensureToday();
    const undo = this.undoStore().byItem;
    return [...this.stock.values()].map((s) => ({
      id: s.id,
      name: this.menu.get(s.id)!.name,
      category: this.menu.get(s.id)!.category,
      pricePesewas: this.menu.get(s.id)!.pricePesewas,
      imageUrl: imageUrl(s.id, this.menu.get(s.id)!.imageVersion),
      left: s.left,
      soldOut: s.soldOut,
      canUndo: s.soldOut || undo[s.id]?.kind === "count",
    }));
  }

  /** Add a pan, take portions off, set a count, mark sold out or undo. Broadcasts `stock`. */
  async kitchenAction(itemId: string, action: StockActionBody): Promise<KitchenActionResult> {
    return this.exclusive(() => this.kitchenActionNow(itemId, action));
  }

  private async kitchenActionNow(
    itemId: string,
    action: StockActionBody,
  ): Promise<KitchenActionResult> {
    await this.ensureToday();
    const current = this.stock.get(itemId);
    if (!current) return { ok: false, error: "unknown_item" };

    const store = this.undoStore();
    const result = kitchenAction(current, action, store.byItem[itemId] ?? null);
    if (!result.ok) return { ok: false, error: result.error };
    const { level, undo } = result.value;

    // D1 first: if it fails, nothing changes here and the kitchen sees an error.
    await this.db
      .update(schema.dailyStock)
      .set({ portionsLeft: level.left, soldOut: level.soldOut })
      .where(and(eq(schema.dailyStock.date, this.date), eq(schema.dailyStock.itemId, itemId)));

    this.stock.set(itemId, { id: itemId, left: level.left, soldOut: level.soldOut });
    if (undo) store.byItem[itemId] = undo;
    else delete store.byItem[itemId];
    this.ctx.storage.kv.put(UNDO_KEY, store);

    await this.broadcast("all", this.stockMessage());
    return { ok: true, items: await this.kitchenStock() };
  }
  // ---- Student orders (F6) --------------------------------------------------

  private orderView(o: OpenOrder): CurrentOrder {
    const ahead = peopleAhead(o, [...this.openOrders.values()]);
    return {
      id: o.id,
      ticket: o.ticket,
      pin: o.pin,
      status: o.status,
      items: o.items.map((i) => ({ ...i, name: this.nameOf(i.itemId) })),
      totalPesewas: orderTotal(o.items),
      confirmedAt: o.confirmedAt,
      calledAt: o.calledAt,
      deadline: deadlineFor(o, this.settings),
      ahead,
      waitSec: estimatedWaitSeconds(ahead, this.serviceSec()),
      callAtPeopleLeft: this.settings.callAtPeopleLeft,
      topUpMethod: o.topUpMethod,
    };
  }

  private openOrderOf(userId: string): OpenOrder | undefined {
    return [...this.openOrders.values()].find((o) => o.userId === userId);
  }

  /** The student's open order today, or null. */
  async currentOrder(userId: string): Promise<CurrentOrder | null> {
    await this.ensureToday();
    const o = this.openOrderOf(userId);
    return o ? this.orderView(o) : null;
  }

  /**
   * Confirm a student's order (S4 → S5). Checks one open order per day, the
   * balance and the stock again, takes the portions, and gives a ticket, a PIN
   * and a start status: CALLED if the wait is short, otherwise WAITING. With
   * `topUp`, an order beyond the balance is taken: the student pays the rest
   * that way at the counter.
   */
  async confirmOrder(
    userId: string,
    lines: OrderLine[],
    topUp?: TopUpMethod,
  ): Promise<ConfirmResult> {
    return this.exclusive(() => this.confirmOrderNow(userId, lines, topUp));
  }

  private async confirmOrderNow(
    userId: string,
    lines: OrderLine[],
    topUp?: TopUpMethod,
  ): Promise<ConfirmResult> {
    await this.ensureToday();
    if (this.openOrderOf(userId)) return { ok: false, error: "has_open_order" };

    const priced = this.priceItems(lines);
    if (!priced.ok) return priced;
    const items = priced.items;
    const money = await this.checkBalance(userId, items, topUp);
    if (!money.ok) return money;

    const itemIds = portions(items);
    const taken = take(Object.fromEntries(this.stock), itemIds);
    if (!taken.ok) return { ok: false, error: "sold_out", itemId: taken.itemId };

    const now = new Date().toISOString();
    const ahead = this.openOrders.size;
    const status = startStatus(ahead, this.serviceSec(), this.settings);
    const order: OpenOrder = {
      id: crypto.randomUUID(),
      ticket: this.lastTicket + 1,
      pin: generatePin(this.usedPins),
      userId,
      status,
      confirmedAt: now,
      calledAt: status === "CALLED" ? now : null,
      items,
      topUpMethod: money.topUpMethod,
    };

    // D1 first, in one batch: if it fails, nothing is taken and no PIN is used.
    await this.db.batch([
      this.db.insert(schema.orders).values({
        id: order.id,
        date: this.date,
        ticket: order.ticket,
        pin: order.pin,
        userId,
        status,
        totalPesewas: orderTotal(items),
        confirmedAt: now,
        calledAt: order.calledAt,
        paymentMethod: "meal_plan",
        topUpMethod: order.topUpMethod,
      }),
      ...items.map((i) => this.db.insert(schema.orderItems).values({ orderId: order.id, ...i })),
      ...this.stockWrites(taken.value, itemIds),
    ]);

    for (const id of new Set(itemIds)) this.stock.set(id, { id, ...taken.value[id]! });
    this.openOrders.set(order.id, order);
    this.usedPins.add(order.pin);
    this.lastTicket = order.ticket;

    await this.broadcast("all", this.stockMessage());
    // Sends the new order its place (and calls it if it is already near the front).
    await this.queueChanged();
    return { ok: true, order: this.orderView(order) };
  }

  /** Today's price for each line, with its quantity; refuses items not on today's menu. */
  private priceItems(
    lines: OrderLine[],
    keep: OrderItem[] = [],
  ): { ok: true; items: OrderItem[] } | { ok: false; error: "unknown_item"; itemId: string } {
    const items: OrderItem[] = [];
    for (const { itemId, qty } of lines) {
      // An item already in the order keeps the price it was ordered at.
      const kept = keep.find((k) => k.itemId === itemId);
      const m = this.menu.get(itemId);
      if (kept) items.push({ ...kept, qty });
      else if (m) items.push({ itemId, pricePesewas: m.pricePesewas, qty });
      else return { ok: false, error: "unknown_item", itemId };
    }
    return { ok: true, items };
  }

  /**
   * Can the student pay for these items: from the Meal Plan, or with a top-up
   * by cash or MoMo at the counter for what it doesn't cover? The top-up is
   * kept only when one is needed.
   */
  private async checkBalance(
    userId: string,
    items: OrderItem[],
    topUp: TopUpMethod | undefined,
  ): Promise<
    | { ok: true; topUpMethod: TopUpMethod | null }
    | { ok: false; error: "no_meal_plan" | "not_enough_balance"; balancePesewas?: number }
  > {
    const balance = await this.mealPlan.balance(userId);
    if (balance === null) return { ok: false, error: "no_meal_plan" };
    if (canAffordItems(balance, items)) return { ok: true, topUpMethod: null };
    if (!topUp) return { ok: false, error: "not_enough_balance", balancePesewas: balance };
    return { ok: true, topUpMethod: topUp };
  }

  /** Why a student without an open order cannot change one: paid already, or none at all. */
  private async noOpenOrder(userId: string): Promise<{ ok: false; error: NoOrderError }> {
    const [paid] = await this.db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.date, this.date),
          eq(schema.orders.userId, userId),
          inArray(schema.orders.status, ["PAID", "COLLECTED"]),
        ),
      )
      .limit(1);
    return { ok: false, error: paid ? "already_paid" : "no_open_order" };
  }

  private nameOf(itemId: string): string {
    return this.menu.get(itemId)?.name ?? this.names.get(itemId) ?? itemId;
  }

  /**
   * These items, once each, leaving out any no longer on today's menu (turned
   * off by the admin while in an open order): their portions have nowhere to go back to.
   */
  private onSale(itemIds: readonly string[]): string[] {
    return [...new Set(itemIds)].filter((id) => this.stock.has(id));
  }

  /** Write the order's new stock levels for these items, as statements for a D1 batch. */
  private stockWrites(levels: Stock, itemIds: string[]) {
    return [...new Set(itemIds)].map((id) =>
      this.db
        .update(schema.dailyStock)
        .set({ portionsLeft: levels[id]!.left })
        .where(and(eq(schema.dailyStock.date, this.date), eq(schema.dailyStock.itemId, id))),
    );
  }

  private orderMessage(view: CurrentOrder): Live {
    return {
      t: "order",
      status: view.status,
      ahead: view.ahead,
      waitSec: view.waitSec,
      deadline: view.deadline,
      // The counter can change the items too, so the phone always gets them.
      items: view.items,
      totalPesewas: view.totalPesewas,
    };
  }

  /**
   * Change the items of the student's open order (S6). Removed portions go back
   * and added ones are taken in one step; the PIN, ticket and place stay the same.
   */
  async editOrder(userId: string, lines: OrderLine[], topUp?: TopUpMethod): Promise<EditResult> {
    return this.exclusive(() => this.editOrderNow(userId, lines, topUp));
  }

  private async editOrderNow(
    userId: string,
    lines: OrderLine[],
    topUp?: TopUpMethod,
  ): Promise<EditResult> {
    await this.ensureToday();
    const order = this.openOrderOf(userId);
    if (!order) return this.noOpenOrder(userId);
    return this.changeItems(order, lines, { topUp });
  }

  /**
   * The counter changes an open order's items (C2 · Edit order), when the
   * student at the desk wants to add or swap something. Same stock rules as
   * S6; the balance is not checked here, since C2 can take any difference by
   * cash or MoMo. The student's phone gets the new items.
   */
  async counterEditOrder(orderId: string, lines: OrderLine[]): Promise<CounterEditResult> {
    return this.exclusive(async () => {
      await this.ensureToday();
      await this.expireDue();
      const order = this.openOrders.get(orderId);
      if (!order?.userId) return this.notChargeable(orderId);
      const r = await this.changeItems(order, lines, null);
      if (r.ok) return { ok: true };
      if (r.error === "unknown_item" || r.error === "sold_out") {
        return { ok: false, error: r.error, itemId: r.itemId };
      }
      return { ok: false, error: "not_editable" };
    });
  }

  /**
   * Replace an open order's items: removed portions go back and added ones are
   * taken in one step; the PIN, ticket and place stay the same. `student`: the
   * student's own edit, so the balance (and any top-up) is checked again; null
   * for the counter's, which leaves both to C2.
   */
  private async changeItems(
    order: OpenOrder,
    lines: OrderLine[],
    student: { topUp?: TopUpMethod } | null,
  ): Promise<EditResult> {
    const userId = order.userId!;
    const priced = this.priceItems(lines, order.items);
    if (!priced.ok) return priced;
    const edited = editOrderRule({ ...order, items: order.items }, priced.items);
    if (!edited.ok) return { ok: false, error: "not_editable" };
    let topUpMethod = order.topUpMethod;
    if (student) {
      const money = await this.checkBalance(userId, priced.items, student.topUp);
      if (!money.ok) return money;
      topUpMethod = money.topUpMethod;
    }

    // In portions, so going from 1 to 3 fufu takes two more.
    const before = portions(order.items);
    const after = portions(priced.items);
    const stock = applyEdit(Object.fromEntries(this.stock), before, after);
    if (!stock.ok) return { ok: false, error: "sold_out", itemId: stock.itemId };
    const diff = diffItems(before, after);
    const removed = this.onSale(diff.removed);
    const added = [...new Set(diff.added)];

    await this.db.batch([
      this.db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, order.id)),
      ...priced.items.map((i) =>
        this.db.insert(schema.orderItems).values({ orderId: order.id, ...i }),
      ),
      this.db
        .update(schema.orders)
        .set({ totalPesewas: orderTotal(priced.items), topUpMethod })
        .where(eq(schema.orders.id, order.id)),
      ...this.stockWrites(stock.value, [...removed, ...added]),
    ]);

    for (const id of [...removed, ...added]) this.stock.set(id, { id, ...stock.value[id]! });
    order.items = priced.items;
    order.topUpMethod = topUpMethod;

    const view = this.orderView(order);
    if (removed.length || added.length) await this.broadcast("all", this.stockMessage());
    await this.sendToUser(userId, this.orderMessage(view));
    return { ok: true, order: view };
  }

  /** Cancel the student's open order (S5b): portions go back and it leaves the queue. */
  async cancelOrder(userId: string): Promise<CancelResult> {
    return this.exclusive(() => this.cancelOrderNow(userId));
  }

  private async cancelOrderNow(userId: string): Promise<CancelResult> {
    await this.ensureToday();
    const order = this.openOrderOf(userId);
    if (!order) return this.noOpenOrder(userId);
    if (!canMove(order.status, "CANCELLED")) return { ok: false, error: "already_paid" };
    await this.cancelOpen(order);
    return { ok: true };
  }

  /**
   * C2 · The student at the desk no longer wants their unpaid order: the
   * counter cancels it for them, as S5b would. Nothing was charged.
   */
  async counterCancel(orderId: string, counterUserId: string): Promise<CounterCancelResult> {
    return this.exclusive(async () => {
      await this.ensureToday();
      await this.expireDue();
      const order = this.openOrders.get(orderId);
      if (!order?.userId) return this.notChargeable(orderId);
      await this.cancelOpen(order, counterUserId);
      return { ok: true, ticket: order.ticket };
    });
  }

  /** Cancel an open order: portions go back, it leaves the queue, the student is told. */
  private async cancelOpen(order: OpenOrder, counterUserId?: string): Promise<void> {
    const userId = order.userId!;
    const stock = release(Object.fromEntries(this.stock), portions(order.items));
    const itemIds = this.onSale(order.items.map((i) => i.itemId));
    const now = new Date().toISOString();

    await this.db.batch([
      this.db
        .update(schema.orders)
        .set({ status: "CANCELLED", cancelledAt: now })
        .where(eq(schema.orders.id, order.id)),
      ...this.stockWrites(stock, itemIds),
      ...(counterUserId
        ? [
            this.db
              .insert(schema.timingLog)
              .values({ orderId: order.id, event: "cancelled", at: now, counterUserId }),
          ]
        : []),
    ]);

    for (const id of itemIds) this.stock.set(id, { id, ...stock[id]! });
    this.openOrders.delete(order.id);

    await this.broadcast("all", this.stockMessage());
    await this.queueChanged();
    await this.sendToUser(userId, {
      t: "order",
      status: "CANCELLED",
      ahead: 0,
      waitSec: 0,
      deadline: now,
    });
  }

  // ---- Counter (F8) ---------------------------------------------------------

  /** Why an order that is not open cannot be charged: paid, expired, cancelled or unknown. */
  private async notChargeable(orderId: string): Promise<ChargeResult & { ok: false }> {
    const [row] = await this.db
      .select({
        status: schema.orders.status,
        paidAt: schema.orders.paidAt,
        expiredAt: schema.orders.expiredAt,
      })
      .from(schema.orders)
      .where(and(eq(schema.orders.id, orderId), eq(schema.orders.date, this.date)));
    switch (row?.status) {
      case "PAID":
      case "COLLECTED":
        return { ok: false, error: "already_paid", paidAt: row.paidAt };
      case "EXPIRED":
        return { ok: false, error: "expired", expiredAt: row.expiredAt };
      case "CANCELLED":
        return { ok: false, error: "cancelled" };
      case "REFUNDED":
        return { ok: false, error: "refunded" };
      default:
        return { ok: false, error: "not_found" };
    }
  }

  /**
   * Charge an order at the counter (C2 → C3) and mark it PAID. The student can
   * pay it all by cash or MoMo, which leaves their Meal Plan alone. Otherwise
   * the balance is read again here. If it is too low (fix 13), the cashier can
   * remove items, or take the difference by cash or MoMo. A second charge for the same order
   * is refused, and the unique order_id on meal_plan_charges would stop it anyway.
   */
  async charge(orderId: string, counterUserId: string, body: ChargeBody): Promise<ChargeResult> {
    return this.exclusive(() => this.chargeNow(orderId, counterUserId, body));
  }

  private async chargeNow(
    orderId: string,
    counterUserId: string,
    body: ChargeBody,
  ): Promise<ChargeResult> {
    await this.ensureToday();
    // Past its deadline but the alarm hasn't run yet: it is expired, not chargeable.
    await this.expireDue();
    const order = this.openOrders.get(orderId);
    if (!order?.userId) return this.notChargeable(orderId);
    const userId = order.userId;

    const before = order.items.map((i) => i.itemId);
    const missing = body.removeItemIds.find((id) => !before.includes(id));
    if (missing) return { ok: false, error: "not_in_order", itemId: missing };
    const items = order.items.filter((i) => !body.removeItemIds.includes(i.itemId));
    if (items.length === 0) return { ok: false, error: "empty_order" };

    const balance = await this.mealPlan.balance(userId);
    if (balance === null && !body.payAll) return { ok: false, error: "no_meal_plan" };
    const total = orderTotal(items);
    // With nothing left on the Meal Plan, the "difference" is the whole order.
    const payAll = body.payAll ?? (balance === 0 ? body.payDifference : undefined);
    const mealPlanAmount = payAll ? 0 : Math.min(total, balance ?? 0);
    const difference = payAll ? 0 : total - mealPlanAmount;
    if (difference > 0 && !body.payDifference) {
      return {
        ok: false,
        error: "balance_too_low",
        balancePesewas: balance ?? 0,
        totalPesewas: total,
      };
    }

    // A removed line gives back all its portions.
    const removedLines = order.items.filter((i) => body.removeItemIds.includes(i.itemId));
    const stock = release(Object.fromEntries(this.stock), portions(removedLines));
    const removed = this.onSale(body.removeItemIds);
    const now = new Date().toISOString();

    await this.db.batch([
      this.db
        .update(schema.orders)
        .set({
          status: "PAID",
          paidAt: now,
          totalPesewas: total,
          paymentMethod: payAll ?? "meal_plan",
          differencePesewas: difference,
          differenceMethod: difference > 0 ? body.payDifference : null,
        })
        .where(eq(schema.orders.id, orderId)),
      ...(payAll ? [] : this.mealPlan.chargeStatements(userId, orderId, mealPlanAmount, now)),
      ...removed.map((id) =>
        this.db
          .delete(schema.orderItems)
          .where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.itemId, id))),
      ),
      ...this.stockWrites(stock, removed),
      this.db
        .insert(schema.timingLog)
        .values({ orderId, event: "charged", at: now, counterUserId }),
    ]);

    for (const id of removed) this.stock.set(id, { id, ...stock[id]! });
    this.openOrders.delete(orderId);
    this.chargeTimes.push(now);

    if (removed.length) await this.broadcast("all", this.stockMessage());
    await this.queueChanged();
    await this.sendToUser(userId, {
      t: "order",
      status: "PAID",
      ahead: 0,
      waitSec: 0,
      deadline: now,
    });

    // The coupon carries the student's ID.
    const [student] = await this.db
      .select({ studentId: schema.users.studentId })
      .from(schema.users)
      .where(eq(schema.users.id, userId));

    return {
      ok: true,
      receipt: {
        orderId,
        ticket: order.ticket,
        studentId: student?.studentId ?? null,
        items: items.map((i) => ({
          ...i,
          name: this.nameOf(i.itemId),
        })),
        walkup: false,
        paymentMethod: payAll ?? "meal_plan",
        totalPesewas: total,
        mealPlanPesewas: mealPlanAmount,
        differencePesewas: difference,
        differenceMethod: difference > 0 ? (body.payDifference ?? null) : null,
        newBalancePesewas: (balance ?? 0) - mealPlanAmount,
        paidAt: now,
      },
    };
  }

  // ---- Refunds (C6) ---------------------------------------------------------

  /**
   * Refund a paid order: someone came back to cancel it after paying. Only an
   * order paid today: the Meal Plan is a daily amount, and the counter's cash
   * and MoMo are counted by day. The Meal Plan part goes back on the Meal Plan;
   * the counter hands back cash and MoMo itself. With `restock`, the food was
   * never handed over, so its portions go back on sale.
   */
  async refund(orderId: string, counterUserId: string, body: RefundBody): Promise<RefundResult> {
    return this.exclusive(() => this.refundNow(orderId, counterUserId, body));
  }

  private async refundNow(
    orderId: string,
    counterUserId: string,
    body: RefundBody,
  ): Promise<RefundResult> {
    await this.ensureToday();
    const [order] = await this.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    if (!order) return { ok: false, error: "not_found" };
    if (order.status === "REFUNDED") {
      return { ok: false, error: "already_refunded", refundedAt: order.refundedAt };
    }
    if (!canMove(order.status, "REFUNDED") || !order.paidAt || !order.paymentMethod) {
      return { ok: false, error: "not_paid" };
    }
    if (order.date !== this.date) return { ok: false, error: "not_today" };

    const items = await this.db
      .select({
        itemId: schema.orderItems.itemId,
        qty: schema.orderItems.qty,
        pricePesewas: schema.orderItems.pricePesewas,
      })
      .from(schema.orderItems)
      .where(eq(schema.orderItems.orderId, orderId));
    const method = order.paymentMethod;
    const mealPlanAmount =
      method === "meal_plan" ? order.totalPesewas - order.differencePesewas : 0;
    const handBack = method === "meal_plan" ? order.differencePesewas : order.totalPesewas;
    const handBackMethod = method === "meal_plan" ? order.differenceMethod : method;

    // Only dishes still on sale get their portions back.
    const restocked = body.restock ? this.onSale(items.map((i) => i.itemId)) : [];
    const stock = release(
      Object.fromEntries(this.stock),
      portions(items.filter((i) => restocked.includes(i.itemId))),
    );
    const now = new Date().toISOString();

    await this.db.batch([
      this.db
        .update(schema.orders)
        .set({ status: "REFUNDED", refundedAt: now })
        .where(eq(schema.orders.id, orderId)),
      ...this.stockWrites(stock, restocked),
      this.db
        .insert(schema.timingLog)
        .values({ orderId, event: "refunded", at: now, counterUserId }),
      ...(order.userId && mealPlanAmount > 0
        ? [this.mealPlan.refundStatement(order.userId, mealPlanAmount, now)]
        : []),
    ]);

    for (const id of restocked) this.stock.set(id, { id, ...stock[id]! });
    if (restocked.length) await this.broadcast("all", this.stockMessage());
    // The student's phone reads its balance again and says what happened.
    if (order.userId) {
      await this.sendToUser(order.userId, {
        t: "order",
        status: "REFUNDED",
        ahead: 0,
        waitSec: 0,
        deadline: now,
      });
    }

    return {
      ok: true,
      receipt: {
        orderId,
        ticket: order.ticket,
        walkup: order.userId === null,
        paymentMethod: method,
        totalPesewas: order.totalPesewas,
        mealPlanPesewas: mealPlanAmount,
        differencePesewas: handBack,
        differenceMethod: handBack > 0 ? handBackMethod : null,
        restocked: restocked.length > 0,
        refundedAt: now,
      },
    };
  }

  // ---- Walk-up orders (F12) ------------------------------------------------

  /**
   * A visitor or non-Meal Plan customer at the counter (C4), paying cash or
   * mobile money. Takes stock from the same counts as student orders, and is
   * paid at once, so it never enters the virtual queue. It still gets a ticket
   * (for the coupon) and a PIN (every order has one; nobody needs to type it).
   */
  async walkup(counterUserId: string, body: WalkupBody): Promise<WalkupResult> {
    return this.exclusive(() => this.walkupNow(counterUserId, body));
  }

  private async walkupNow(counterUserId: string, body: WalkupBody): Promise<WalkupResult> {
    await this.ensureToday();
    // The same item twice in the list counts as one line with both quantities.
    const lines = new Map<string, number>();
    for (const { itemId, qty } of body.items) lines.set(itemId, (lines.get(itemId) ?? 0) + qty);

    const items: { itemId: string; qty: number; pricePesewas: number }[] = [];
    for (const [itemId, qty] of lines) {
      const m = this.menu.get(itemId);
      if (!m) return { ok: false, error: "unknown_item", itemId };
      items.push({ itemId, qty, pricePesewas: m.pricePesewas });
    }
    const taken = take(Object.fromEntries(this.stock), portions(items));
    if (!taken.ok) {
      const s = this.stock.get(taken.itemId!);
      return {
        ok: false,
        error: taken.error,
        itemId: taken.itemId!,
        left: s && !s.soldOut ? s.left : 0,
      };
    }

    const now = new Date().toISOString();
    const total = items.reduce((sum, i) => sum + i.qty * i.pricePesewas, 0);
    const id = crypto.randomUUID();
    const ticket = this.lastTicket + 1;
    const pin = generatePin(this.usedPins);
    const itemIds = [...lines.keys()];

    await this.db.batch([
      this.db.insert(schema.orders).values({
        id,
        date: this.date,
        ticket,
        pin,
        userId: null,
        status: "PAID",
        totalPesewas: total,
        confirmedAt: now,
        paidAt: now,
        paymentMethod: body.paymentMethod,
      }),
      ...items.map((i) => this.db.insert(schema.orderItems).values({ orderId: id, ...i })),
      ...this.stockWrites(taken.value, itemIds),
      this.db
        .insert(schema.timingLog)
        .values({ orderId: id, event: "charged", at: now, counterUserId }),
    ]);

    for (const itemId of itemIds) this.stock.set(itemId, { id: itemId, ...taken.value[itemId]! });
    this.usedPins.add(pin);
    this.lastTicket = ticket;
    // The counter's time on a walk-up counts towards the measured service time.
    this.chargeTimes.push(now);

    await this.broadcast("all", this.stockMessage());
    return {
      ok: true,
      receipt: {
        orderId: id,
        ticket,
        items: items.map((i) => ({ ...i, name: this.menu.get(i.itemId)!.name })),
        walkup: true,
        paymentMethod: body.paymentMethod,
        studentId: null,
        totalPesewas: total,
        mealPlanPesewas: 0,
        differencePesewas: 0,
        differenceMethod: null,
        newBalancePesewas: 0,
        paidAt: now,
      },
    };
  }

  // ---- Kitchen adds dishes and photos ---------------------------------------

  /**
   * Add a dish or drink to the menu (K1, A1), with its photo. It goes on sale
   * today with the given portions, and every screen loads the menu again:
   * students see it for the first time already with its picture. Added off
   * (A1), it waits until the admin turns it on. A name already in use, by a dish
   * on or off, is refused.
   */
  async addDish(
    body: AdminDishBody,
    photo: { contentType: string; base64: string },
  ): Promise<AddDishResult> {
    return this.exclusive(async () => {
      await this.ensureToday();
      const dishes = await this.allDishes();
      const same = sameName(dishes, body.name);
      if (same) return { ok: false, error: "name_taken", name: same.name, active: same.active };
      const id = newDishId(body.name, new Set(dishes.map((d) => d.id)));
      const sort =
        Math.max(-1, ...dishes.filter((d) => d.category === body.category).map((d) => d.sort)) + 1;
      await this.db.batch([
        this.db.insert(schema.menuItems).values({
          id,
          name: body.name,
          description: body.description,
          category: body.category,
          pricePesewas: body.pricePesewas,
          startingPortions: body.startingPortions,
          sort: sort === 0 ? SECTION_SORT[body.category] : sort,
          active: body.active,
          imageVersion: photoVersion(0),
        }),
        this.db.insert(schema.menuImages).values({
          itemId: id,
          contentType: photo.contentType,
          data: photo.base64,
          updatedAt: new Date().toISOString(),
        }),
        // Off: no count for today. Turning it on gives it its starting portions.
        ...(body.active
          ? [
              this.db.insert(schema.dailyStock).values({
                date: this.date,
                itemId: id,
                portionsLeft: body.startingPortions,
                soldOut: false,
              }),
            ]
          : []),
      ]);
      // Reload so the new dish takes its place in menu order.
      await this.loadDay(this.date);
      await this.broadcast("all", { t: "menu" });
      await this.broadcast("all", this.stockMessage());
      return { ok: true, id, items: await this.kitchenStock() };
    });
  }

  /** Every dish, on or off. */
  private allDishes() {
    return this.db
      .select({
        id: schema.menuItems.id,
        name: schema.menuItems.name,
        category: schema.menuItems.category,
        active: schema.menuItems.active,
        sort: schema.menuItems.sort,
      })
      .from(schema.menuItems);
  }

  /** Save a new photo of a dish, on or off; every screen loads the menu again to show it. */
  async setPhoto(itemId: string, contentType: string, base64: string): Promise<boolean> {
    return this.exclusive(async () => {
      await this.ensureToday();
      const [dish] = await this.db
        .select({ imageVersion: schema.menuItems.imageVersion })
        .from(schema.menuItems)
        .where(eq(schema.menuItems.id, itemId));
      if (!dish) return false;
      const now = new Date().toISOString();
      const version = photoVersion(dish.imageVersion);
      await this.db.batch([
        this.db
          .insert(schema.menuImages)
          .values({ itemId, contentType, data: base64, updatedAt: now })
          .onConflictDoUpdate({
            target: schema.menuImages.itemId,
            set: { contentType, data: base64, updatedAt: now },
          }),
        this.db
          .update(schema.menuItems)
          .set({ imageVersion: version })
          .where(eq(schema.menuItems.id, itemId)),
      ]);
      const entry = this.menu.get(itemId);
      if (entry) entry.imageVersion = version;
      await this.broadcast("all", { t: "menu" });
      return true;
    });
  }

  // ---- Admin (F13) ----------------------------------------------------------

  async getSettings(): Promise<Settings> {
    await this.ensureToday();
    return { ...this.settings };
  }

  /**
   * Save new settings (A1). They apply at once: holds made shorter expire the
   * orders now past their deadline, a bigger "come now" number calls those
   * students now, every open order hears its new deadline, and the expiry
   * alarm moves. Students' and the counter's menus load again for the new
   * queue threshold.
   */
  async updateSettings(next: Settings): Promise<Settings> {
    return this.exclusive(async () => {
      await this.ensureToday();
      const keys = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];
      const [first, ...rest] = keys.map((key) =>
        this.db
          .insert(schema.settings)
          .values({ key, value: String(next[key]) })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value: String(next[key]) } }),
      );
      await this.db.batch([first!, ...rest]);
      this.settings = Object.fromEntries(keys.map((k) => [k, next[k]])) as unknown as Settings;

      // expireDue moves the queue itself when it expires anything.
      if ((await this.expireDue()) === 0) await this.queueChanged();
      await this.broadcast(["student", "counter"], { t: "menu" });
      return { ...this.settings };
    });
  }

  /** Every dish, on or off, in menu order (A1). */
  async adminMenu(): Promise<AdminMenuItem[]> {
    const rows = await this.db
      .select()
      .from(schema.menuItems)
      .orderBy(schema.menuItems.sort, schema.menuItems.name);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      category: r.category,
      pricePesewas: r.pricePesewas,
      active: r.active,
      startingPortions: r.startingPortions,
      imageUrl: imageUrl(r.id, r.imageVersion),
    }));
  }

  /**
   * Change a dish (A1). A new price is for new orders: open ones keep what they
   * were ordered at. Turning a dish off takes it off today's menu; turning it on
   * puts it back (with its starting portions, if it wasn't on sale yet today).
   * Starting portions are for the next day; the kitchen sets today's count.
   * A new name can't be another dish's.
   */
  async updateMenuItem(itemId: string, patch: AdminMenuPatchBody): Promise<UpdateDishResult> {
    return this.exclusive(async () => {
      await this.ensureToday();
      if (patch.name !== undefined) {
        const others = (await this.allDishes()).filter((d) => d.id !== itemId);
        const same = sameName(others, patch.name);
        if (same) return { ok: false, error: "name_taken", name: same.name, active: same.active };
      }
      const updated = await this.db
        .update(schema.menuItems)
        .set(patch)
        .where(eq(schema.menuItems.id, itemId))
        .returning({ id: schema.menuItems.id });
      if (updated.length === 0) return { ok: false, error: "unknown_item" };
      await this.loadDay(this.date);
      await this.broadcast("all", { t: "menu" });
      await this.broadcast("all", this.stockMessage());
      return { ok: true, items: await this.adminMenu() };
    });
  }

  // ---- Errors (F15) ---------------------------------------------------------

  /**
   * A server error, for /api/admin/health: today's count and the last few.
   * Kept in Durable Object storage, so every Worker's errors land in one place.
   */
  async recordError(entry: ErrorEntry): Promise<void> {
    const today = accraDate();
    const stored = this.ctx.storage.kv.get<ErrorLog>(ERRORS_KEY);
    const log: ErrorLog = stored?.date === today ? stored : { date: today, count: 0, recent: [] };
    log.count++;
    log.recent = [entry, ...log.recent].slice(0, MAX_RECENT_ERRORS);
    this.ctx.storage.kv.put(ERRORS_KEY, log);
  }

  async errorLog(): Promise<ErrorLog> {
    const today = accraDate();
    const stored = this.ctx.storage.kv.get<ErrorLog>(ERRORS_KEY);
    return stored?.date === today ? stored : { date: today, count: 0, recent: [] };
  }

  // ---- Virtual queue (F9) ---------------------------------------------------

  /** The wait for someone ordering now: everyone open is ahead of them. */
  private waitNow(): { ahead: number; waitSec: number } {
    const ahead = this.openOrders.size;
    return { ahead, waitSec: estimatedWaitSeconds(ahead, this.serviceSec()) };
  }

  /**
   * After every change to the queue (confirm, charge, cancel, expiry): call
   * every WAITING order with `callAtPeopleLeft` or fewer ahead, send each open
   * order its new place, and tell all students the wait for ordering now.
   * Only WAITING orders are called, so nobody is called twice.
   */
  private async queueChanged(): Promise<void> {
    const toCall = whoToCall([...this.openOrders.values()], this.settings);
    if (toCall.length) {
      const now = new Date().toISOString();
      const [first, ...rest] = toCall.map((o) =>
        this.db
          .update(schema.orders)
          .set({ status: "CALLED", calledAt: now })
          .where(and(eq(schema.orders.id, o.id), eq(schema.orders.status, "WAITING"))),
      );
      try {
        await this.db.batch([first!, ...rest]);
        for (const o of toCall) {
          o.status = "CALLED";
          o.calledAt = now;
        }
      } catch (err) {
        // The change that got us here is saved; these calls are retried on the next one.
        console.error("queue: calling failed", err);
      }
    }

    for (const o of this.openOrders.values()) {
      if (o.userId) await this.sendToUser(o.userId, this.orderMessage(this.orderView(o)));
    }
    const called = toCall.filter((o) => o.userId && o.status === "CALLED");
    for (const o of called) {
      await this.sendToUser(o.userId!, {
        t: "called",
        pin: o.pin,
        deadline: deadlineFor(o, this.settings),
      });
    }
    // The "come now" push, for phones with the app closed (F10). Sent in the
    // background so the counter isn't kept waiting on push services.
    if (called.length) this.ctx.waitUntil(this.pushCalled(called.map((o) => o.userId!)));
    await this.broadcast(["student"], this.queueMessage());
    await this.broadcast(["counter", "kitchen"], this.counterMessage());
    // A new order or a call can bring the earliest deadline forward.
    await this.scheduleExpiry();
  }

  // ---- Expiry (F11) ---------------------------------------------------------

  /** Keep one alarm, at the earliest deadline among open orders (or none). */
  private async scheduleExpiry(): Promise<void> {
    const next = nextDeadline([...this.openOrders.values()], this.settings);
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Date.parse(next));
  }

  /** When the earliest deadline comes: expire every order past its deadline. */
  override async alarm(): Promise<void> {
    await this.exclusive(async () => {
      await this.ensureToday();
      await this.expireDue();
      // Nothing was due (a deadline moved, or the day changed): set the next one.
      await this.scheduleExpiry();
    });
  }

  /** When the next expiry alarm is set for, or null. For /admin/live and tests. */
  async expiryAlarm(): Promise<string | null> {
    const at = await this.ctx.storage.getAlarm();
    return at === null ? null : new Date(at).toISOString();
  }

  /**
   * Expire every open order past its deadline: portions go back, the student is
   * told, and the queue moves up. Runs inside `exclusive`. Returns how many expired.
   */
  private async expireDue(): Promise<number> {
    const now = new Date().toISOString();
    const due = [...this.openOrders.values()].filter((o) => isExpired(o, this.settings, now));
    if (due.length === 0) return 0;

    const itemIds = due.flatMap((o) => portions(o.items));
    const stock = release(Object.fromEntries(this.stock), itemIds);
    const changed = this.onSale(itemIds);

    // D1 first. The status check means an order paid meanwhile is never expired.
    await this.db.batch([
      this.db
        .update(schema.orders)
        .set({ status: "EXPIRED", expiredAt: now })
        .where(
          and(
            inArray(
              schema.orders.id,
              due.map((o) => o.id),
            ),
            inArray(schema.orders.status, ["WAITING", "CALLED"]),
          ),
        ),
      ...this.stockWrites(stock, changed),
    ]);

    for (const id of changed) this.stock.set(id, { id, ...stock[id]! });
    for (const o of due) this.openOrders.delete(o.id);

    await this.broadcast("all", this.stockMessage());
    for (const o of due) {
      if (!o.userId) continue;
      await this.sendToUser(o.userId, {
        t: "order",
        status: "EXPIRED",
        ahead: 0,
        waitSec: 0,
        deadline: now,
      });
    }
    await this.queueChanged();
    return due.length;
  }

  // ---- "Come now" push (F10) ------------------------------------------------

  /** The last pushes sent, newest first, for /admin/live and tests. */
  private pushes: PushLogEntry[] = [];

  /** Push to every saved browser of these students. Gone subscriptions are deleted. */
  private async pushCalled(userIds: string[]): Promise<void> {
    const vapid = vapidFromEnv(this.env);
    if (!vapid) return; // Push not set up here; the open app still shows the banner.
    const subs = await this.db
      .select({
        endpoint: schema.pushSubscriptions.endpoint,
        userId: schema.pushSubscriptions.userId,
      })
      .from(schema.pushSubscriptions)
      .where(inArray(schema.pushSubscriptions.userId, userIds));
    // Don't deliver after the food is released.
    const ttl = this.settings.holdAfterCallMinutes * 60;
    await Promise.all(
      subs.map(async (sub) => {
        let status: number;
        try {
          status = await sendPush(sub, vapid, ttl);
        } catch (err) {
          console.error("push failed", err);
          status = 0;
        }
        this.pushes.unshift({
          userId: sub.userId,
          service: new URL(sub.endpoint).hostname,
          status,
          at: new Date().toISOString(),
        });
        if (status === 404 || status === 410) {
          await this.db
            .delete(schema.pushSubscriptions)
            .where(eq(schema.pushSubscriptions.endpoint, sub.endpoint));
        }
      }),
    );
    this.pushes.length = Math.min(this.pushes.length, 50);
  }

  /** Recent pushes (newest first): who, which push service, and its answer. */
  async pushLog(): Promise<PushLogEntry[]> {
    return [...this.pushes];
  }

  private counterMessage(): Live {
    const open = [...this.openOrders.values()];
    return {
      t: "counter",
      waiting: open.filter((o) => o.status === "WAITING").length,
      called: open.filter((o) => o.status === "CALLED").length,
    };
  }
}

/** The URL of a dish's photo; the version makes a new photo a new URL, so caches never serve the old one. */
/**
 * A new photo's version: the upload time in seconds, or one more than the last
 * if that is later. Photos are cached for a year by URL (?v=version), so a
 * version is never used twice for a dish, even after its photo was cleared
 * and the count started again; otherwise a phone could keep the old picture.
 */
export function photoVersion(previous: number, nowMs = Date.now()): number {
  return Math.max(previous + 1, Math.floor(nowMs / 1000));
}

function imageUrl(id: string, version: number): string | null {
  return version > 0 ? `/api/images/menu/${id}?v=${version}` : null;
}

/** Where a new section starts in menu order (matches the seed). */
const SECTION_SORT: Record<MenuCategory, number> = { main: 0, side: 20, drink: 40, takeout: 60 };

/** "Kelewele & groundnuts" → "kelewele_groundnuts", made unique among `taken`. */
export function newDishId(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "dish";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  return id;
}

function sameName<T extends { name: string }>(dishes: T[], name: string): T | undefined {
  const key = dishKey(name);
  return dishes.find((d) => dishKey(d.name) === key);
}

/** Settings rows (text values) over the defaults. Unknown keys and bad numbers are ignored. */
function parseSettings(rows: { key: string; value: string }[]): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const { key, value } of rows) {
    const n = Number(value);
    if (key in out && Number.isFinite(n)) out[key as keyof Settings] = n;
  }
  return out;
}

/** The single Hallmark instance. */
export function getHallmark(env: Env): DurableObjectStub<Hallmark> {
  return env.HALLMARK.getByName("hallmark");
}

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
 */
import { ORDER_STATUSES, type Live, type LiveAudience, type Role } from "@hungerbytes/core";
import { DurableObject } from "cloudflare:workers";
import { and, eq, inArray, sql } from "drizzle-orm";
import { accraDate, getDb, schema, type Db } from "../db";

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
  itemIds: string[];
}

/** Internal headers the Worker sets after checking the session. Never trusted from outside. */
export const LIVE_USER_HEADER = "x-hb-user";
export const LIVE_ROLE_HEADER = "x-hb-role";

export const HEARTBEAT_PING = "ping";
export const HEARTBEAT_PONG = "pong";

export class Hallmark extends DurableObject<Env> {
  private db: Db;
  private date = "";
  private stock = new Map<string, StockEntry>();
  private openOrders = new Map<string, OpenOrder>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = getDb(env.DB);
    // Answer heartbeats without waking the object (free, and keeps idle costs at zero).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT_PING, HEARTBEAT_PONG));
    ctx.blockConcurrencyWhile(() => this.loadDay(accraDate()));
  }

  /** Load today's stock and open orders from D1. Creates today's stock from the menu if missing. */
  private async loadDay(date: string): Promise<void> {
    await this.db.run(sql`
      INSERT OR IGNORE INTO daily_stock (date, item_id, portions_left, sold_out)
      SELECT ${date}, id, starting_portions, 0 FROM menu_items WHERE active = 1
    `);

    const stockRows = await this.db
      .select({
        id: schema.dailyStock.itemId,
        left: schema.dailyStock.portionsLeft,
        soldOut: schema.dailyStock.soldOut,
      })
      .from(schema.dailyStock)
      .innerJoin(schema.menuItems, eq(schema.menuItems.id, schema.dailyStock.itemId))
      .where(and(eq(schema.dailyStock.date, date), eq(schema.menuItems.active, true)))
      .orderBy(schema.menuItems.sort);

    const orderRows = await this.db
      .select()
      .from(schema.orders)
      .where(
        and(eq(schema.orders.date, date), inArray(schema.orders.status, ["WAITING", "CALLED"])),
      );
    const itemRows = orderRows.length
      ? await this.db
          .select({ orderId: schema.orderItems.orderId, itemId: schema.orderItems.itemId })
          .from(schema.orderItems)
          .where(
            inArray(
              schema.orderItems.orderId,
              orderRows.map((o) => o.id),
            ),
          )
      : [];

    this.date = date;
    this.stock = new Map(stockRows.map((s) => [s.id, s]));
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
          itemIds: itemRows.filter((i) => i.orderId === o.id).map((i) => i.itemId),
        },
      ]),
    );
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

  /** Today's date, stock and open orders, as Hallmark sees them. */
  async snapshot(): Promise<{ date: string; stock: StockEntry[]; openOrders: OpenOrder[] }> {
    await this.ensureToday();
    return {
      date: this.date,
      stock: [...this.stock.values()],
      openOrders: [...this.openOrders.values()].sort((a, b) => a.ticket - b.ticket),
    };
  }
}

/** The single Hallmark instance. */
export function getHallmark(env: Env): DurableObjectStub<Hallmark> {
  return env.HALLMARK.getByName("hallmark");
}

import type { CurrentOrder } from "@hungerbytes/core";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password";
import { getHallmark, type Hallmark, type OpenOrder } from "../src/hallmark/Hallmark";
import { call, connect, cookieFor, seed, today } from "./helpers";

// Its own file, so Hallmark starts fresh: any wait means the virtual queue, and
// "come now" at 3 people left. Holds are the defaults: 45 min, or 15 after the call.
const students = ["x1", "x2", "x3", "x4", "x5"];
const orders: CurrentOrder[] = [];
let sockets: Awaited<ReturnType<typeof connect>>[] = [];

const hallmark = () => getHallmark(env);
const MIN = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MIN).toISOString();

const jollofLeft = async () =>
  (await hallmark().snapshot()).stock.find((s) => s.id === "jollof")!.left;
const statusOf = async (id: string) =>
  (await env.DB.prepare("SELECT status, expired_at FROM orders WHERE id = ?").bind(id).first()) as {
    status: string;
    expired_at: string | null;
  };

/** Move an order's times into the past in D1, as if it had been waiting that long. */
async function backdate(id: string, confirmedMinutesAgo: number, calledMinutesAgo: number) {
  await env.DB.prepare("UPDATE orders SET confirmed_at = ?, called_at = ? WHERE id = ?")
    .bind(ago(confirmedMinutesAgo), calledMinutesAgo === null ? null : ago(calledMinutesAgo), id)
    .run();
  await hallmark().reload();
}

beforeAll(async () => {
  await seed();
  const { passwordHash, salt } = await hashPassword("demo1234");
  await env.DB.batch([
    env.DB.prepare("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'"),
    env.DB.prepare("UPDATE settings SET value = '3' WHERE key = 'callAtPeopleLeft'"),
    ...students.flatMap((u) => [
      env.DB.prepare(
        "INSERT INTO users (id, username, display_name, role, password_hash, salt) VALUES (?, ?, ?, 'student', ?, ?)",
      ).bind(`u_${u}`, u, u.toUpperCase(), passwordHash, salt),
      env.DB.prepare(
        "INSERT INTO meal_plan_accounts (user_id, balance_pesewas) VALUES (?, 5000)",
      ).bind(`u_${u}`),
    ]),
  ]);
  await hallmark().reload();
  sockets = await Promise.all(students.map((u) => connect(u)));
});

describe("expiry", () => {
  it("keeps one alarm, at the earliest deadline", async () => {
    expect(await hallmark().expiryAlarm()).toBeNull();
    for (const u of students) {
      const r = await hallmark().confirmOrder(`u_${u}`, [{ itemId: "jollof", qty: 1 }]);
      if (!r.ok) throw new Error(r.error);
      orders.push(r.order);
    }
    // x1–x4 are called at once (0–3 ahead): held 15 min. x5 waits: held 45 min.
    expect(orders.map((o) => o.status)).toEqual([
      "CALLED",
      "CALLED",
      "CALLED",
      "CALLED",
      "WAITING",
    ]);
    expect(await hallmark().expiryAlarm()).toBe(orders[0]!.deadline);
    expect(Date.parse(orders[0]!.deadline) - Date.parse(orders[0]!.calledAt!)).toBe(15 * MIN);
    expect(Date.parse(orders[4]!.deadline) - Date.parse(orders[4]!.confirmedAt)).toBe(45 * MIN);
  });

  it("a no-show expires: portions back, the student told, the next student called", async () => {
    const before = await jollofLeft();
    const x1 = orders[0]!;
    // x1 was called 16 minutes ago and never came.
    await backdate(x1.id, 16, 16);
    // Its deadline was a minute ago, so the alarm fires straight away, on its own.
    await expect.poll(async () => (await statusOf(x1.id)).status).toBe("EXPIRED");

    const row = await statusOf(x1.id);
    expect(row.status).toBe("EXPIRED");
    expect(row.expired_at).not.toBeNull();
    expect(await jollofLeft()).toBe(before + 1);
    expect((await hallmark().snapshot()).openOrders.map((o) => o.id)).not.toContain(x1.id);

    // x1's phone hears it; everyone sees the stock come back.
    await sockets[0]!.next((m) => m.t === "order" && m.status === "EXPIRED");
    await sockets[2]!.next(
      (m) => m.t === "stock" && m.items.some((i) => i.id === "jollof" && i.left === before + 1),
    );
    // x5 moved up to 3 ahead and is called.
    await sockets[4]!.next((m) => m.t === "called");
    expect((await hallmark().currentOrder("u_x5"))?.status).toBe("CALLED");
    expect(await hallmark().currentOrder("u_x1")).toBeNull();

    // The next alarm is for the next deadline.
    const next = (await hallmark().snapshot()).openOrders.map((o) => o.id);
    expect(next).toHaveLength(4);
    expect(await hallmark().expiryAlarm()).not.toBeNull();
  });

  it("the counter sees the expired PIN (C5), and cannot charge it", async () => {
    const x1 = orders[0]!;
    const cookie = await cookieFor("ben");
    const res = await call(`/counter/orders/by-pin/${x1.pin}`, { headers: { cookie } });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; expiredAt: string };
    expect(body.error).toBe("expired");
    expect(body.expiredAt).toBe((await statusOf(x1.id)).expired_at);

    const r = await hallmark().charge(x1.id, "u_ben", { removeItemIds: [] });
    expect(r).toMatchObject({ ok: false, error: "expired" });
    // x1 opens the app later: no open order, and when it expired.
    const mine = await call("/orders/current", { headers: { cookie: await cookieFor("x1") } });
    expect(mine.status).toBe(404);
    expect(await mine.json()).toEqual({ error: "no_open_order", expiredAt: body.expiredAt });
  });

  it("an order past its deadline is expired at charge time, even before the alarm runs", async () => {
    const x2 = orders[1]!;
    // Confirmed 50 min ago (past the 45-minute hold), changed in memory only, so no
    // alarm is set for it: as if the alarm were a moment late.
    await runInDurableObject(hallmark(), (h: Hallmark) => {
      const open = (h as unknown as { openOrders: Map<string, OpenOrder> }).openOrders;
      const o = open.get(x2.id)!;
      o.confirmedAt = ago(50);
      o.calledAt = null;
    });
    expect((await statusOf(x2.id)).status).toBe("CALLED");
    const r = await hallmark().charge(x2.id, "u_ben", { removeItemIds: [] });
    expect(r).toMatchObject({ ok: false, error: "expired" });
    expect((await statusOf(x2.id)).status).toBe("EXPIRED");
    // Nothing was charged.
    const charges = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM meal_plan_charges WHERE order_id = ?",
    )
      .bind(x2.id)
      .first<{ n: number }>();
    expect(charges!.n).toBe(0);
  });

  it("a paid order is never expired; with no open orders, there is no alarm", async () => {
    const open = (await hallmark().snapshot()).openOrders;
    for (const o of open) {
      const r = await hallmark().charge(o.id, "u_ben", { removeItemIds: [] });
      expect(r.ok).toBe(true);
    }
    expect(await hallmark().expiryAlarm()).toBeNull();
    expect(await runDurableObjectAlarm(hallmark())).toBe(false);
    for (const o of open) expect((await statusOf(o.id)).status).toBe("PAID");
  });

  it("an order left open from an earlier day is expired when the day loads", async () => {
    const yesterday = new Date(Date.parse(today()) - 24 * 60 * MIN).toISOString().slice(0, 10);
    await env.DB.prepare(
      `INSERT INTO orders (id, date, ticket, pin, user_id, status, total_pesewas, confirmed_at, payment_method)
       VALUES ('old', ?, 1, '13579', 'u_x1', 'WAITING', 1500, ?, 'meal_plan')`,
    )
      .bind(yesterday, `${yesterday}T12:00:00.000Z`)
      .run();
    await hallmark().reload();
    expect((await statusOf("old")).status).toBe("EXPIRED");
  });
});

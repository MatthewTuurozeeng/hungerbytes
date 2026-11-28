import type { CurrentOrder, Live } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password";
import { getHallmark } from "../src/hallmark/Hallmark";
import { connect, seed } from "./helpers";

// Its own file, so Hallmark starts fresh with these settings: a trigger of 0 min
// (any wait at all means the virtual queue) and "come now" at 3 people left.
const N = 8;
const students = Array.from({ length: N }, (_, i) => `q${i + 1}`);
let orders: CurrentOrder[] = [];
let sockets: Awaited<ReturnType<typeof connect>>[] = [];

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
  sockets = await Promise.all(students.map((u) => connect(u)));
});

const hallmark = () => getHallmark(env);
const calls = (i: number) => sockets[i]!.received.filter((m) => m.t === "called");
const lastOrderMsg = (i: number) =>
  sockets[i]!.received.filter((m): m is Extract<Live, { t: "order" }> => m.t === "order").at(-1);

describe("virtual queue", () => {
  it("at confirm: ticket 1 comes now; up to 3 ahead are called; the rest wait", async () => {
    for (const u of students) {
      const r = await hallmark().confirmOrder(`u_${u}`, [{ itemId: "egg", qty: 1 }]);
      if (!r.ok) throw new Error(r.error);
      orders.push(r.order);
    }
    orders = orders.sort((a, b) => a.ticket - b.ticket);
    const snap = await hallmark().snapshot();
    expect(snap.openOrders.map((o) => o.status)).toEqual([
      "CALLED", // 0 ahead
      "CALLED", // 1
      "CALLED", // 2
      "CALLED", // 3
      "WAITING", // 4
      "WAITING",
      "WAITING",
      "WAITING",
    ]);
    // The last student was told their place: 7 ahead.
    await sockets[7]!.next((m) => m.t === "order" && m.ahead === 7);
    expect(lastOrderMsg(7)).toMatchObject({ status: "WAITING", ahead: 7, waitSec: 7 * 30 });
  });

  it("each charge counts everyone down, and calls each student exactly once at 3 ahead", async () => {
    // Serve tickets 1–5 in order.
    for (let served = 0; served < 5; served++) {
      const r = await hallmark().charge(orders[served]!.id, "u_ben", { removeItemIds: [] });
      expect(r.ok).toBe(true);

      // Student 8 counts down without asking: 7 − served − 1 ahead.
      const ahead = 7 - served - 1;
      await sockets[7]!.next((m) => m.t === "order" && m.ahead === ahead);

      // Whoever is now at 3 ahead has just been called.
      const atThree = served + 4;
      if (atThree < N) {
        await sockets[atThree]!.next((m) => m.t === "called");
        expect(lastOrderMsg(atThree)).toMatchObject({ status: "CALLED", ahead: 3 });
      }
    }
    // Every student was called exactly once (tickets 1–4 at confirm had no `called` message
    // only if they never waited; 5–8 waited and were each called once).
    for (let i = 4; i < N; i++) expect(calls(i), students[i]).toHaveLength(1);
    for (let i = 0; i < 4; i++) expect(calls(i).length, students[i]).toBeLessThanOrEqual(1);
  });

  it("the called message carries the PIN and a 15-minute hold", async () => {
    const m = calls(7)[0]!;
    expect(m).toMatchObject({ t: "called", pin: orders[7]!.pin });
    if (m.t !== "called") return;
    const row = await env.DB.prepare("SELECT status, called_at FROM orders WHERE id = ?")
      .bind(orders[7]!.id)
      .first<{ status: string; called_at: string }>();
    expect(row?.status).toBe("CALLED");
    expect(Date.parse(m.deadline) - Date.parse(row!.called_at)).toBe(15 * 60_000);
  });

  it("out of order: charging ticket 8 before 6 and 7 moves nobody back", async () => {
    await hallmark().charge(orders[7]!.id, "u_ben", { removeItemIds: [] });
    const snap = await hallmark().snapshot();
    expect(snap.openOrders.map((o) => o.ticket)).toEqual([orders[5]!.ticket, orders[6]!.ticket]);
    await sockets[6]!.next((m) => m.t === "order" && m.ahead === 1);
    expect(calls(6)).toHaveLength(1);
  });

  it("students without an order get the wait for ordering now (S2)", async () => {
    const kofi = await connect("kofi");
    await hallmark().cancelOrder(`u_${students[6]}`);
    // One open order left (ticket 6). After 6 charges the service time is measured
    // from real charge gaps, which are milliseconds apart in this test.
    expect(await kofi.next((m) => m.t === "queue")).toMatchObject({ t: "queue", ahead: 1 });
    kofi.ws.close();
    for (const s of sockets) s.ws.close();
  });
});

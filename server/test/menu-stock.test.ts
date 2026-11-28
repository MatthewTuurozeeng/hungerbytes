import type { KitchenItem, Live, MenuToday } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { call, connect, cookieFor, seed, today } from "./helpers";

beforeAll(seed);

const ALL_IDS = [
  "jollof",
  "plain_rice",
  "fried_rice",
  "fufu",
  "banku",
  "kenkey",
  "redred",
  "indomie",
  "spaghetti",
  "chicken",
  "sausage",
  "egg",
  "fried_egg",
  "water_small",
  "water_large",
  "malta",
  "cocktail",
  "coke",
  "paper_bag",
  "plate",
];

const get = async (path: string, username: string) =>
  call(path, { headers: { cookie: await cookieFor(username) } });

const kitchen = async (itemId: string, body: unknown, username = "akos") =>
  call(`/kitchen/stock/${itemId}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: JSON.stringify(body),
  });

const itemIn = (items: KitchenItem[], id: string) => items.find((i) => i.id === id)!;
const stockOf = (m: Live, id: string) =>
  m.t === "stock" ? m.items.find((i) => i.id === id) : null;

describe("GET /api/menu/today", () => {
  it("lists today's dishes with prices and portions left", async () => {
    const res = await get("/menu/today", "ama");
    expect(res.status).toBe(200);
    const body = (await res.json()) as MenuToday;
    expect(body.items.map((i) => i.id)).toEqual(ALL_IDS);
    expect(body.items[0]).toEqual({
      id: "jollof",
      name: "Jollof rice",
      pricePesewas: 1500,
      left: 30,
      soldOut: false,
      category: "main",
      description: "Smoky party-style jollof",
      imageUrl: null,
    });
    expect(body.items.find((i) => i.id === "coke")).toMatchObject({ category: "drink", left: 48 });
    // Takeout last: a paper bag and a takeaway container, GH₵ 2.00 each.
    expect(body.items.slice(-2)).toMatchObject([
      { id: "paper_bag", name: "Paper bag", category: "takeout", pricePesewas: 200 },
      { id: "plate", name: "Takeaway container", category: "takeout", pricePesewas: 200 },
    ]);
    expect(body.counter).toEqual({ ahead: 0, waitSec: 0, queueTriggerMinutes: 5, open: false });
  });

  it("is for students and the counter only", async () => {
    expect((await get("/menu/today", "ben")).status).toBe(200);
    expect((await get("/menu/today", "akos")).status).toBe(403);
    expect((await call("/menu/today")).status).toBe(401);
  });
});

describe("GET /api/me/balance", () => {
  it("returns the signed-in student's own balance", async () => {
    const res = await get("/me/balance", "ama");
    expect(await res.json()).toEqual({ balancePesewas: 3000 });
    const kofi = await get("/me/balance", "kofi");
    expect(await kofi.json()).toEqual({ balancePesewas: 1500 });
  });

  it("is for students only", async () => {
    expect((await get("/me/balance", "ben")).status).toBe(403);
  });
});

describe("kitchen stock (K1)", () => {
  it("+20 updates D1 and every connected screen", async () => {
    const ama = await connect("ama");
    const ben = await connect("ben");
    await ama.next((m) => m.t === "stock"); // the one sent on connect

    const res = await kitchen("jollof", { action: "add", amount: 20 });
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: KitchenItem[] };
    expect(itemIn(items, "jollof")).toEqual({
      id: "jollof",
      name: "Jollof rice",
      category: "main",
      pricePesewas: 1500,
      imageUrl: null,
      left: 50,
      soldOut: false,
      canUndo: true,
    });

    const seen = await ama.next((m) => stockOf(m, "jollof")?.left === 50);
    expect(stockOf(seen, "jollof")).toEqual({ id: "jollof", left: 50, soldOut: false });
    await ben.next((m) => stockOf(m, "jollof")?.left === 50);

    const row = await env.DB.prepare(
      "SELECT portions_left AS n FROM daily_stock WHERE date = ? AND item_id = 'jollof'",
    )
      .bind(today())
      .first<{ n: number }>();
    expect(row?.n).toBe(50);

    // Undo takes the pan off again.
    const undo = await kitchen("jollof", { action: "undo" });
    const after = ((await undo.json()) as { items: KitchenItem[] }).items;
    expect(itemIn(after, "jollof")).toMatchObject({ left: 30, canUndo: false });
    ama.ws.close();
    ben.ws.close();
  });

  it("red red sold out reaches a student's menu, and undo brings it back", async () => {
    const kofi = await connect("kofi");
    await kitchen("redred", { action: "soldOut" });
    await kofi.next((m) => stockOf(m, "redred")?.soldOut === true);

    const menu = (await (await get("/menu/today", "kofi")).json()) as MenuToday;
    expect(menu.items.find((i) => i.id === "redred")).toMatchObject({ soldOut: true, left: 30 });

    const kitchenView = (await (await get("/kitchen/stock", "akos")).json()) as {
      items: KitchenItem[];
    };
    expect(itemIn(kitchenView.items, "redred")).toMatchObject({ soldOut: true, canUndo: true });

    await kitchen("redred", { action: "undo" });
    await kofi.next((m) => stockOf(m, "redred")?.soldOut === false);
    kofi.ws.close();
  });

  it("typing an exact count, −1, and the limits", async () => {
    let res = await kitchen("chicken", { action: "set", count: 1 });
    expect(itemIn(((await res.json()) as { items: KitchenItem[] }).items, "chicken").left).toBe(1);
    res = await kitchen("chicken", { action: "remove", amount: 1 });
    expect(itemIn(((await res.json()) as { items: KitchenItem[] }).items, "chicken").left).toBe(0);
    res = await kitchen("chicken", { action: "remove", amount: 1 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "none_left" });
    // Undo reverses the last change only: back to 1.
    res = await kitchen("chicken", { action: "undo" });
    expect(itemIn(((await res.json()) as { items: KitchenItem[] }).items, "chicken").left).toBe(1);
    res = await kitchen("chicken", { action: "undo" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "nothing_to_undo" });
  });

  it("rejects bad requests", async () => {
    expect((await kitchen("pizza", { action: "add", amount: 20 })).status).toBe(404);
    expect((await kitchen("egg", { action: "add", amount: 0 })).status).toBe(400);
    expect((await kitchen("egg", { action: "explode" })).status).toBe(400);
  });

  it("only the kitchen can change stock", async () => {
    expect((await kitchen("egg", { action: "soldOut" }, "ama")).status).toBe(403);
    expect((await kitchen("egg", { action: "soldOut" }, "ben")).status).toBe(403);
    expect((await get("/kitchen/stock", "ama")).status).toBe(403);
  });
});

describe("the wait on S2", () => {
  it("counts open orders × the service time", async () => {
    const add = (id: string, ticket: number, pin: string, status: string) =>
      env.DB.prepare(
        `INSERT INTO orders (id, date, ticket, pin, user_id, status, total_pesewas, confirmed_at)
         VALUES (?, ?, ?, ?, 'u_esi', ?, 0, ?)`,
      )
        .bind(id, today(), ticket, pin, status, `${today()}T12:00:00.000Z`)
        .run();
    await add("w1", 101, "11111", "WAITING");
    await add("w2", 102, "11112", "CALLED");
    await add("w3", 103, "11113", "PAID");
    await env.DB.prepare(
      "UPDATE settings SET value = '40' WHERE key = 'defaultServiceSeconds'",
    ).run();

    // A fresh instance loads these from D1 (the shared one already has today loaded).
    const fresh = env.HALLMARK.get(env.HALLMARK.newUniqueId());
    const { counter } = await fresh.menuToday();
    expect(counter).toEqual({ ahead: 2, waitSec: 80, queueTriggerMinutes: 5, open: false });
  });
});

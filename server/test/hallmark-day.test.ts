import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { buildSeedSql } from "../seed/sql";

// Its own file, so Hallmark starts fresh here (each test file has its own storage).
describe("Hallmark start of day", () => {
  it("creates today's stock from the menu when it is missing", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const seed = await buildSeedSql(today);
    await env.DB.batch(seed.map((s) => env.DB.prepare(s)));
    // A new day: menu exists, but no stock rows for today yet. Banku is off the menu.
    await env.DB.prepare("DELETE FROM daily_stock").run();
    await env.DB.prepare("UPDATE menu_items SET starting_portions = 12 WHERE id = 'chicken'").run();
    await env.DB.prepare("UPDATE menu_items SET active = 0 WHERE id = 'banku'").run();

    const snap = await getHallmark(env).snapshot();

    expect(snap.date).toBe(today);
    // Every active dish, in menu order (Food, Sides & extras, Drinks), without banku.
    expect(snap.stock.map((s) => s.id)).toEqual([
      "jollof",
      "plain_rice",
      "fried_rice",
      "fufu",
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
    ]);
    expect(snap.stock.find((s) => s.id === "chicken")).toEqual({
      id: "chicken",
      left: 12,
      soldOut: false,
    });
    const rows = await env.DB.prepare("SELECT count(*) AS n FROM daily_stock WHERE date = ?")
      .bind(today)
      .first<{ n: number }>();
    expect(rows?.n).toBe(19);
    expect(snap.openOrders).toEqual([]);
  });

  it("loads today's open orders with their items, lowest ticket first", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const add = (id: string, ticket: number, pin: string, status: string, items: string[]) =>
      env.DB.batch([
        env.DB.prepare(
          `INSERT INTO orders (id, date, ticket, pin, user_id, status, total_pesewas, confirmed_at)
           VALUES (?, ?, ?, ?, 'u_ama', ?, 0, ?)`,
        ).bind(id, today, ticket, pin, status, `${today}T12:00:00.000Z`),
        ...items.map((it) =>
          env.DB.prepare(
            "INSERT INTO order_items (order_id, item_id, qty, price_pesewas) VALUES (?, ?, 1, 0)",
          ).bind(id, it),
        ),
      ]);
    await add("o2", 2, "48220", "CALLED", ["fufu"]);
    await add("o1", 1, "48219", "WAITING", ["jollof", "chicken"]);
    await add("o3", 3, "48221", "PAID", ["egg"]);

    // Hallmark already loaded today in the test above; a new instance reloads from D1.
    const fresh = env.HALLMARK.get(env.HALLMARK.newUniqueId());
    const snap = await fresh.snapshot();
    expect(
      snap.openOrders.map((o) => [o.ticket, o.status, o.items.map((i) => i.itemId).sort()]),
    ).toEqual([
      [1, "WAITING", ["chicken", "jollof"]],
      [2, "CALLED", ["fufu"]],
    ]);
  });
});

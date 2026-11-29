import { formatGhs } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { verifyPassword } from "../src/auth/password";
import { getDb, schema } from "../src/db";
import { DEMO_PASSWORD } from "../seed/data";
import { buildSeedSql } from "../seed/sql";

const TODAY = "2026-11-26";

async function seed() {
  const statements = await buildSeedSql(TODAY);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
}

describe("seed", () => {
  it("runs twice without errors and returns Ama with GH₵ 110.00", async () => {
    await seed();
    await seed();

    const db = getDb(env.DB);
    const [ama] = await db
      .select({
        username: schema.users.username,
        role: schema.users.role,
        balance: schema.mealPlanAccounts.balancePesewas,
      })
      .from(schema.users)
      .innerJoin(schema.mealPlanAccounts, eq(schema.mealPlanAccounts.userId, schema.users.id))
      .where(eq(schema.users.username, "ama"));

    expect(ama).toEqual({ username: "ama", role: "student", balance: 11000 });
    expect(formatGhs(ama!.balance)).toBe("GH₵ 110.00");

    expect(await db.$count(schema.users)).toBe(6);
    expect(await db.$count(schema.menuItems)).toBe(20);
    expect(await db.$count(schema.dailyStock, eq(schema.dailyStock.date, TODAY))).toBe(20);
    expect(await db.$count(schema.settings)).toBe(5);
  });

  it("does not overwrite data changed since the last seed", async () => {
    await seed();
    await env.DB.prepare(
      "UPDATE meal_plan_accounts SET balance_pesewas = 100 WHERE user_id = 'u_ama'",
    ).run();
    await seed();
    const row = await env.DB.prepare(
      "SELECT balance_pesewas AS b FROM meal_plan_accounts WHERE user_id = 'u_ama'",
    ).first<{ b: number }>();
    expect(row?.b).toBe(100);
  });

  it("stores hashed passwords that verify, never the plain password", async () => {
    await seed();
    const db = getDb(env.DB);
    const users = await db.select().from(schema.users);
    for (const u of users) {
      expect(u.passwordHash).not.toContain(DEMO_PASSWORD);
      expect(u.passwordHash).toMatch(/^pbkdf2-sha256\$50000\$/);
    }
    const ben = users.find((u) => u.username === "ben")!;
    expect(await verifyPassword(DEMO_PASSWORD, ben)).toBe(true);
    expect(await verifyPassword("wrong", ben)).toBe(false);
  });
});

// Tests in one file share a database, so each uses its own dates and IDs.
describe("constraints", () => {
  it("a PIN cannot be used twice on the same day", async () => {
    const add = (id: string, ticket: number, date = TODAY) =>
      env.DB.prepare(
        `INSERT INTO orders (id, date, ticket, pin, status, total_pesewas, confirmed_at)
         VALUES (?, ?, ?, '48219', 'WAITING', 1500, '2026-11-26T12:00:00Z')`,
      )
        .bind(id, date, ticket)
        .run();
    await add("o1", 1);
    await expect(add("o2", 2)).rejects.toThrow(/UNIQUE/);
    await expect(add("o3", 1, "2026-11-27")).resolves.toBeDefined(); // fine on another day
  });

  it("an order can only be charged once", async () => {
    await seed();
    await env.DB.prepare(
      `INSERT INTO orders (id, date, ticket, pin, user_id, status, total_pesewas, confirmed_at)
       VALUES ('o_charge', '2026-11-28', 1, '48219', 'u_ama', 'CALLED', 3000, '2026-11-26T12:00:00Z')`,
    ).run();
    const charge = (id: string) =>
      env.DB.prepare(
        `INSERT INTO meal_plan_charges (id, user_id, order_id, amount_pesewas) VALUES (?, 'u_ama', 'o_charge', 3000)`,
      )
        .bind(id)
        .run();
    await charge("c1");
    await expect(charge("c2")).rejects.toThrow(/UNIQUE/);
  });
});

import {
  expect,
  request,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { execSync } from "node:child_process";
import { DEMO_MENU } from "../../server/seed/data";

/** The tests' own app and database, apart from `npm run dev` (see playwright.config.ts). */
export const BASE = "http://localhost:5174";
/** wrangler's option for the tests' database, server/.wrangler/e2e. */
export const E2E_DB = "--persist-to .wrangler/e2e";
const root = new URL("../..", import.meta.url).pathname;

/**
 * Sign in in a fresh browser and wait until its live socket has received
 * today's stock. `options` overrides the project's device, e.g. a desktop for
 * the counter in a test that also has a phone.
 */
export async function signedInPage(
  browser: Browser,
  username: string,
  options: BrowserContextOptions = {},
): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE, ...options });
  const page = await context.newPage();
  const firstMessage = page
    .waitForEvent("websocket", (ws) => ws.url().endsWith("/api/live"))
    .then((ws) => ws.waitForEvent("framereceived"));
  await page.goto("/login");
  await page.getByLabel("Student ID or username").fill(username);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL("/login");
  await firstMessage;
  return page;
}

/** An API client signed in as `username`. Dispose it when done. */
export async function apiAs(username: string) {
  const api = await request.newContext({ baseURL: BASE });
  const res = await api.post("/api/auth/login", { data: { username, password: "demo1234" } });
  expect(res.status()).toBe(200);
  return api;
}

/**
 * Start today over in the test database: no orders, every dish back to its
 * starting portions and on sale (at its seed price), demo balances and
 * settings restored. Then Hallmark reads it again.
 */
export async function resetToday() {
  const byId = (value: (d: (typeof DEMO_MENU)[number]) => number) =>
    `CASE id ${DEMO_MENU.map((d) => `WHEN '${d.id}' THEN ${value(d)}`).join(" ")} END`;
  const statements = [
    // Every seed dish on, at its seed price and starting portions (A1 changes them).
    `UPDATE menu_items SET active = 1, price_pesewas = ${byId((d) => d.pricePesewas)},
       starting_portions = ${byId((d) => d.startingPortions)}
       WHERE id IN (${DEMO_MENU.map((d) => `'${d.id}'`).join(", ")})`,
    "DELETE FROM favourites",
    "DELETE FROM timing_log",
    "DELETE FROM meal_plan_charges",
    "DELETE FROM order_items",
    "DELETE FROM orders",
    `UPDATE daily_stock SET sold_out = 0, portions_left =
       (SELECT starting_portions FROM menu_items WHERE menu_items.id = daily_stock.item_id)`,
    // Different balances for today, so someone can and someone can't afford a dish.
    `UPDATE meal_plan_accounts SET balance_date = date('now'), balance_pesewas = CASE user_id
       WHEN 'u_ama' THEN 3000 WHEN 'u_kofi' THEN 1500 WHEN 'u_esi' THEN 11000
       ELSE balance_pesewas END`,
    // Default settings (core's DEFAULT_SETTINGS) and no queue fillers.
    `UPDATE settings SET value = CASE key
       WHEN 'queueTriggerMinutes' THEN '5' WHEN 'callAtPeopleLeft' THEN '3'
       WHEN 'holdMinutes' THEN '45' WHEN 'holdAfterCallMinutes' THEN '15'
       WHEN 'defaultServiceSeconds' THEN '30' ELSE value END`,
    // Dishes added by tests ("Test …") and every photo: back to the drawings.
    "DELETE FROM menu_images",
    "UPDATE menu_items SET image_version = 0",
    "DELETE FROM daily_stock WHERE item_id LIKE 'test_%'",
    "DELETE FROM menu_items WHERE id LIKE 'test_%'",
    "DELETE FROM meal_plan_accounts WHERE user_id LIKE 'u_fill%'",
    "DELETE FROM sessions WHERE user_id LIKE 'u_fill%'",
    "DELETE FROM users WHERE id LIKE 'u_fill%'",
  ].join("; ");
  execSync(`npm run db:query:local -w server -- "${statements.replace(/\s+/g, " ")}" ${E2E_DB}`, {
    cwd: root,
    stdio: "ignore",
  });
  const admin = await apiAs("admin");
  expect((await admin.post("/api/admin/live/reload")).status()).toBe(200);
  await admin.dispose();
}

/** Run SQL on the test database and return the rows. */
export function sql<T = Record<string, unknown>>(query: string): T[] {
  const out = execSync(
    `npx wrangler d1 execute hungerbytes --local ${E2E_DB} --json --command "${query.replace(/\s+/g, " ")}"`,
    { cwd: `${root}server`, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  return (JSON.parse(out) as { results: T[] }[])[0]!.results;
}

/** Make Hallmark read today from the database again (after changing it with `sql`). */
export async function reloadHallmark() {
  const admin = await apiAs("admin");
  expect((await admin.post("/api/admin/live/reload")).status()).toBe(200);
  await admin.dispose();
}

/**
 * A busy counter: `n` other students' open orders, tickets 1…n, each for an egg.
 * They can't log in; they only fill the queue. Returns their order IDs, first first.
 */
export function addQueueFillers(n: number): string[] {
  const today = new Date().toISOString().slice(0, 10);
  const ids = Array.from({ length: n }, (_, i) => `fill${i + 1}`);
  const statements = ids.flatMap((id, i) => [
    `INSERT INTO users (id, username, display_name, role, password_hash, salt)
       VALUES ('u_${id}', '${id}', 'Filler ${i + 1}', 'student', 'x', 'x')`,
    `INSERT INTO meal_plan_accounts (user_id, balance_pesewas) VALUES ('u_${id}', 5000)`,
    `INSERT INTO orders (id, date, ticket, pin, user_id, status, total_pesewas, confirmed_at, called_at)
       VALUES ('${id}', '${today}', ${i + 1}, '${70001 + i * 7}', 'u_${id}',
               '${i < 4 ? "CALLED" : "WAITING"}', 500, '${new Date().toISOString()}',
               ${i < 4 ? `'${new Date().toISOString()}'` : "NULL"})`,
    `INSERT INTO order_items (order_id, item_id, qty, price_pesewas) VALUES ('${id}', 'egg', 1, 500)`,
  ]);
  sql(statements.join("; "));
  return ids;
}

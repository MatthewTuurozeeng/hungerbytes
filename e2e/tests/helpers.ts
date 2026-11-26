import { expect, request, type Browser, type Page } from "@playwright/test";
import { execSync } from "node:child_process";

export const BASE = "http://localhost:5173";
const root = new URL("../..", import.meta.url).pathname;

/** Sign in in a fresh browser and wait until its live socket has received today's stock. */
export async function signedInPage(browser: Browser, username: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE });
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
 * Start today over in the local database: no orders, every dish back to its
 * starting portions and on sale. Then Hallmark reads it again.
 */
export async function resetToday() {
  const sql = [
    "DELETE FROM timing_log",
    "DELETE FROM meal_plan_charges",
    "DELETE FROM order_items",
    "DELETE FROM orders",
    `UPDATE daily_stock SET sold_out = 0, portions_left =
       (SELECT starting_portions FROM menu_items WHERE menu_items.id = daily_stock.item_id)`,
  ].join("; ");
  execSync(`npm run db:query:local -w server -- "${sql.replace(/\s+/g, " ")}"`, {
    cwd: root,
    stdio: "ignore",
  });
  const admin = await apiAs("admin");
  expect((await admin.post("/api/admin/live/reload")).status()).toBe(200);
  await admin.dispose();
}

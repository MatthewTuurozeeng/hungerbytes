import { devices, expect, test } from "@playwright/test";
import { execSync } from "node:child_process";
import { apiAs, resetToday } from "./helpers";

/**
 * F14 · The built app on weak Wi-Fi. The service worker only runs in the
 * production build, so this builds the client and opens it from the Worker
 * (the tests' wrangler dev on 8788 serves client/dist and the API, as Cloudflare does).
 */
const PROD = "http://localhost:8788";
const root = new URL("../..", import.meta.url).pathname;

test.describe("F14 · offline", () => {
  test.beforeAll(() => {
    execSync("npm run build -w client", { cwd: root, stdio: "ignore" });
  });
  test.beforeEach(resetToday);

  test("S5 opens with the PIN when the phone has no connection", async ({ browser }) => {
    const api = await apiAs("ama");
    const res = await api.post("/api/orders", { data: { itemIds: ["jollof"] } });
    const { order } = (await res.json()) as { order: { pin: string } };
    await api.dispose();
    const pin = `${order.pin.slice(0, 3)} ${order.pin.slice(3)}`;

    const context = await browser.newContext({ ...devices["Pixel 7"], baseURL: PROD });
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Student ID or username").fill("ama");
    await page.getByLabel("Password").fill("demo1234");
    await page.getByRole("button", { name: "Log in" }).click();
    await page.getByRole("button", { name: /View my order/ }).click();
    await expect(page.getByRole("region", { name: "Your order PIN" })).toContainText(pin);

    // The service worker has installed and cached the app.
    await expect
      .poll(() =>
        page.evaluate(async () => {
          await navigator.serviceWorker.ready;
          const shells = (await caches.keys()).filter((k) => k.startsWith("hb-shell-"));
          return shells.length === 1 && !!navigator.serviceWorker.controller;
        }),
      )
      .toBe(true);

    // No connection at all: the page still opens, as Ama, with her PIN.
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("region", { name: "Your order PIN" })).toContainText(pin);
    await expect(page.getByText("No connection.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Items" })).toContainText("Jollof rice");

    // Back online: the live order replaces the saved one.
    await context.setOffline(false);
    await page.reload();
    await expect(page.getByRole("region", { name: "Your order PIN" })).toContainText(pin);
    await expect(page.getByText("No connection.")).toBeHidden();
    await context.close();
  });

  test("logging out leaves nothing of the student's order on the phone", async ({ browser }) => {
    const api = await apiAs("kofi");
    await api.post("/api/orders", { data: { itemIds: ["egg"] } });
    await api.dispose();

    const context = await browser.newContext({ ...devices["Pixel 7"], baseURL: PROD });
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Student ID or username").fill("kofi");
    await page.getByLabel("Password").fill("demo1234");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("button", { name: /View my order/ })).toBeVisible();
    expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual([
      "hb_order:u_kofi",
      "hb_user",
    ]);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
    await context.close();
  });
});

import { expect, request, test, type Browser, type Page } from "@playwright/test";

const BASE = "http://localhost:5173";

/** Sign in in a fresh browser and wait until its live socket has received today's stock. */
async function signedInPage(browser: Browser, username: string): Promise<Page> {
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

/** Put waakye back on sale, so the test starts the same however the last run ended. */
async function resetWaakye() {
  const api = await request.newContext({ baseURL: BASE });
  await api.post("/api/auth/login", { data: { username: "akos", password: "demo1234" } });
  const res = await api.get("/api/kitchen/stock");
  const { items } = (await res.json()) as { items: { id: string; soldOut: boolean }[] };
  if (items.find((i) => i.id === "waakye")?.soldOut) {
    await api.post("/api/kitchen/stock/waakye", { data: { action: "undo" } });
  }
  await api.dispose();
}

test.describe("F5 · menu and kitchen stock", () => {
  test.beforeEach(resetWaakye);

  test("kitchen marks waakye sold out; S3 on another phone updates within a second", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.getByRole("button", { name: "See today's menu" }).click();
    await expect(ama).toHaveURL("/menu");
    const waakye = ama.getByRole("listitem").filter({ hasText: "Waakye" });
    await expect(waakye).toBeVisible();
    await expect(waakye.getByText("Sold out")).toBeHidden();

    const akos = await signedInPage(browser, "akos");
    await akos.getByRole("button", { name: "Mark Waakye sold out" }).click();

    // No reload on Ama's phone.
    await expect(waakye.getByText("Sold out")).toBeVisible({ timeout: 1000 });

    // S2 leaves it off "Today" (fix 8).
    await ama.getByRole("link", { name: "Back" }).click();
    const today = ama.getByRole("region", { name: "Today's menu" });
    await expect(today).toContainText("Jollof rice");
    await expect(today).not.toContainText("Waakye");

    // Undo brings it back everywhere.
    await akos.getByRole("button", { name: "Undo sold out for Waakye" }).click();
    await expect(today).toContainText("Waakye", { timeout: 1000 });
  });

  test("S2 shows the balance, the wait and today's dishes", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    await expect(ama.getByRole("region", { name: "Meal Plan balance" })).toContainText("GH₵");
    await expect(ama.getByRole("region", { name: "Counter" })).toContainText(/queue|wait/);
    await expect(ama.getByRole("region", { name: "Today's menu" })).toContainText("Banku");
  });

  test("+20, typed count and undo on K1", async ({ browser }) => {
    const akos = await signedInPage(browser, "akos");
    const egg = akos.getByRole("listitem").filter({ hasText: "Boiled egg" });

    await egg.getByRole("button", { name: /left of Boiled egg/ }).click();
    await egg.getByLabel("Portions left of Boiled egg").fill("4");
    await egg.getByLabel("Portions left of Boiled egg").press("Enter");
    await expect(egg).toContainText("4 left");
    await expect(egg.getByText("Low")).toBeVisible();

    await egg.getByRole("button", { name: "Add a pan of 20 to Boiled egg" }).click();
    await expect(egg).toContainText("24 left");
    await expect(egg.getByText("Low")).toBeHidden();

    await akos.getByRole("button", { name: "Undo: Boiled egg +20" }).click();
    await expect(egg).toContainText("4 left");

    // Leave it as the seed had it.
    await egg.getByRole("button", { name: /left of Boiled egg/ }).click();
    await egg.getByLabel("Portions left of Boiled egg").fill("30");
    await egg.getByLabel("Portions left of Boiled egg").press("Enter");
    await expect(egg).toContainText("30 left");
  });
});

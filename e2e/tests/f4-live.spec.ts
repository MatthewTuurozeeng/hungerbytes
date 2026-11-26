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

async function sendNotice(text: string) {
  const api = await request.newContext({ baseURL: BASE });
  await api.post("/api/auth/login", { data: { username: "admin", password: "demo1234" } });
  const res = await api.post("/api/admin/live/notice", { data: { text } });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { sent: number };
  await api.dispose();
  return body.sent;
}

test.describe("F4 · live connection", () => {
  test("a test message reaches two signed-in browsers", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    const ben = await signedInPage(browser, "ben");

    const sent = await sendNotice("Lunch is open");
    expect(sent).toBeGreaterThanOrEqual(2);

    await expect(ama.getByRole("status").filter({ hasText: "Lunch is open" })).toBeVisible();
    await expect(ben.getByRole("status").filter({ hasText: "Lunch is open" })).toBeVisible();
  });

  test("losing the network shows Reconnecting… and then recovers", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    const banner = ama.getByRole("status").filter({ hasText: "Reconnecting…" });
    await expect(banner).toBeHidden();

    await ama.context().setOffline(true);
    await expect(banner).toBeVisible();
    await ama.waitForTimeout(10_000); // "kill Wi-Fi for 10 s"
    await expect(banner).toBeVisible();

    await ama.context().setOffline(false);
    await expect(banner).toBeHidden({ timeout: 10_000 });

    // And messages arrive again on the new connection.
    await sendNotice("Back online");
    await expect(ama.getByRole("status").filter({ hasText: "Back online" })).toBeVisible();
  });

  test("signed out, there is no live connection", async ({ page }) => {
    let opened = false;
    page.on("websocket", (ws) => {
      if (ws.url().endsWith("/api/live")) opened = true;
    });
    await page.goto("/login");
    await page.waitForTimeout(1000);
    expect(opened).toBe(false);
  });
});

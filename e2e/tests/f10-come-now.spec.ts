import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASE, addQueueFillers, apiAs, reloadHallmark, resetToday, sql } from "./helpers";

type Order = { id: string; pin: string; status: string; ahead: number };

/**
 * Headless Chrome can't reach Google's push service, so subscribe() is replaced
 * by a fake subscription (kept in localStorage, like a real one survives reloads).
 * Everything else is real: the permission, the service worker, the push event
 * and its notification, and the server.
 * navigator.vibrate is counted.
 */
async function phone(browser: Browser, username: string, userAgent?: string): Promise<Page> {
  const context: BrowserContext = await browser.newContext({ baseURL: BASE, userAgent });
  await context.grantPermissions(["notifications"], { origin: BASE });
  await context.addInitScript(() => {
    const w = window as unknown as { buzzes: number };
    w.buzzes = 0;
    navigator.vibrate = () => {
      w.buzzes++;
      return true;
    };
    const fake = (endpoint: string) => ({
      endpoint,
      expirationTime: null,
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "BEfake", auth: "fake" } }),
      unsubscribe: async () => true,
    });
    if (typeof PushManager !== "undefined") {
      PushManager.prototype.subscribe = async () => {
        const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem("fakePush", endpoint);
        return fake(endpoint) as unknown as PushSubscription;
      };
      PushManager.prototype.getSubscription = async () => {
        const endpoint = localStorage.getItem("fakePush");
        return endpoint ? (fake(endpoint) as unknown as PushSubscription) : null;
      };
    }
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Student ID or username").fill(username);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL("/login");
  return page;
}

async function orderAs(username: string, itemIds: string[]): Promise<Order> {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  const { order } = (await res.json()) as { order: Order };
  await api.dispose();
  return order;
}

type Shown = { title: string; body: string; tag: string };

/**
 * Deliver a push to the page's service worker, as the push service would, and
 * return the notifications it shows. They are recorded inside the worker as it
 * shows them: headless Chrome's getNotifications() doesn't reliably list them.
 */
async function deliverPush(page: Page): Promise<() => Promise<Shown[]>> {
  const cdp = await page.context().newCDPSession(page);
  const registration = new Promise<string>((resolve) => {
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const reg = registrations.find((r) => r.scopeURL.startsWith(BASE) && !r.isDeleted);
      if (reg) resolve(reg.registrationId);
    });
  });
  await cdp.send("ServiceWorker.enable");
  const id = await registration;

  const sw = page.context().serviceWorkers()[0]!;
  await sw.evaluate(() => {
    const g = self as unknown as { shown: Shown[]; registration: ServiceWorkerRegistration };
    g.shown = [];
    const show = g.registration.showNotification.bind(g.registration);
    g.registration.showNotification = async (title: string, options?: NotificationOptions) => {
      await show(title, options);
      g.shown.push({ title, body: options?.body ?? "", tag: options?.tag ?? "" });
    };
  });

  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: BASE,
    registrationId: id,
    data: "",
  });
  return () => sw.evaluate(() => (self as unknown as { shown: Shown[] }).shown);
}

// Full Chromium: the slimmer headless shell can't grant notification permission.
test.use({ channel: "chromium" });

test.describe("F10 · come-now alerts", () => {
  test.beforeEach(async () => {
    await resetToday();
    sql("DELETE FROM push_subscriptions");
  });

  test("turn on the alert after a tap; a push shows the PIN and hold time; called in the app shows the banner", async ({
    browser,
  }) => {
    const fillers = addQueueFillers(4);
    sql("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'");
    await reloadHallmark();
    const order = await orderAs("ama", ["jollof"]);
    expect(order).toMatchObject({ status: "WAITING", ahead: 4 });
    const pin = `${order.pin.slice(0, 3)} ${order.pin.slice(3)}`;

    const ama = await phone(browser, "ama");
    await ama.goto("/order");
    const card = ama.getByRole("region", { name: "Come-now alert" });
    await expect(card).toContainText("Leave the line, not your lunch");
    await card.getByRole("button", { name: "Get a come-now alert" }).click();
    await expect(card).toContainText("✓ Come-now alert is on");
    await expect
      .poll(() => sql<{ user_id: string }>("SELECT user_id FROM push_subscriptions"))
      .toEqual([{ user_id: "u_ama" }]);

    // A push arrives: the service worker fetches the order and writes the alert (fix 3).
    const shown = await deliverPush(ama);
    await expect.poll(shown).toHaveLength(1);
    const [n] = await shown();
    expect(n!.title).toBe("Come to the counter now");
    expect(n!.body).toMatch(
      new RegExp(
        `^4 people left\\. Come within \\d+ min: food held until \\d\\d:\\d\\d\\. PIN ${pin}$`,
      ),
    );
    expect(n!.tag).toBe("come-now");

    // The counter serves one: Ama is 3 ahead and called. The open app shows the banner.
    const ben = await apiAs("ben");
    await ben.post(`/api/counter/orders/${fillers[0]}/charge`, { data: {} });
    await ben.dispose();
    const banner = ama.getByRole("alertdialog", { name: "It's your turn" });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(pin);
    await expect(banner).toContainText(/Come within 1[45] min: food held until \d\d:\d\d/);
    expect(await ama.evaluate(() => (window as unknown as { buzzes: number }).buzzes)).toBe(1);

    await banner.getByRole("button", { name: "Show my order" }).click();
    await expect(banner).toBeHidden();
    await expect(ama).toHaveURL("/order");
    await expect(ama.getByText("Come to the counter now")).toBeVisible();
  });

  test("straight after Confirm order, a sheet asks to turn the alert on, once", async ({
    browser,
  }) => {
    addQueueFillers(4);
    sql("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'");
    await reloadHallmark();

    const ama = await phone(browser, "ama");
    await ama.goto("/menu");
    await ama
      .getByRole("listitem")
      .filter({ hasText: "Jollof rice" })
      .getByRole("button", { name: "Add" })
      .click();
    await ama.getByRole("button", { name: /Review/ }).click();
    await ama.getByRole("button", { name: "Confirm order" }).click();
    await expect(ama).toHaveURL("/order");

    const sheet = ama.getByRole("dialog", { name: "Get told when it's your turn" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(/Order placed · PIN \d{3} \d{2}/);
    await sheet.getByRole("button", { name: "Turn on alerts" }).click();
    await expect(sheet).toBeHidden();
    await expect(ama.getByRole("region", { name: "Come-now alert" })).toContainText(
      "✓ Come-now alert is on",
    );
    await expect
      .poll(() => sql<{ user_id: string }>("SELECT user_id FROM push_subscriptions"))
      .toEqual([{ user_id: "u_ama" }]);

    // A reload doesn't ask again.
    await ama.reload();
    await expect(ama.getByRole("region", { name: "Your order PIN" })).toBeVisible();
    await expect(sheet).toHaveCount(0);

    // "Not now" closes it; the card below can still turn it on.
    const kofi = await phone(browser, "kofi");
    await kofi.goto("/menu");
    await kofi
      .getByRole("listitem")
      .filter({ hasText: "Boiled egg" })
      .getByRole("button", { name: "Add" })
      .click();
    await kofi.getByRole("button", { name: /Review/ }).click();
    await kofi.getByRole("button", { name: "Confirm order" }).click();
    const kofiSheet = kofi.getByRole("dialog", { name: "Get told when it's your turn" });
    await kofiSheet.getByRole("button", { name: "Not now", exact: true }).click();
    await expect(kofiSheet).toBeHidden();
    await expect(
      kofi.getByRole("region", { name: "Come-now alert" }).getByRole("button", {
        name: "Get a come-now alert",
      }),
    ).toBeVisible();
  });

  test("on an iPhone in Safari, it first shows how to add the app to the Home Screen", async ({
    browser,
  }) => {
    addQueueFillers(4);
    sql("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'");
    await reloadHallmark();
    await orderAs("kofi", ["egg"]);

    const iphone =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const kofi = await phone(browser, "kofi", iphone);
    await kofi.goto("/order");
    await kofi.getByRole("button", { name: "Get a come-now alert" }).click();
    const guide = kofi.getByRole("dialog", { name: "Add HungerBytes to your Home Screen" });
    await expect(guide).toBeVisible();
    await expect(guide).toContainText("Add to Home Screen");
    await guide.getByRole("button", { name: "Got it" }).click();
    await expect(guide).toBeHidden();
    // Nothing was subscribed: Safari needs the Home Screen app first.
    expect(sql("SELECT endpoint FROM push_subscriptions")).toEqual([]);
  });
});

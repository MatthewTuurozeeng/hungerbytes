import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  BASE,
  addQueueFillers,
  apiAs,
  reloadHallmark,
  resetToday,
  signedInPage,
  sql,
} from "./helpers";

/**
 * F14 · Accessibility on every screen, in the state people see it: axe (the
 * engine behind Lighthouse's Accessibility audit) finds no WCAG 2.2 A/AA
 * problems, and on the phone every control is at least 44 × 44 px.
 */

async function audit(page: Page, screen: string) {
  // Measure what people see once the screen settles, not a button mid-fade.
  await page.waitForFunction(() =>
    document.getAnimations().every(
      (a) =>
        a.playState !== "running" ||
        a.effect?.getTiming().iterations === Infinity ||
        // Scroll-driven (the landing's sections easing in) follow the scroll, not time.
        !(a.timeline instanceof DocumentTimeline),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    // The HungerBytes wordmark is a logotype: exempt from text contrast (WCAG 1.4.3).
    .exclude('[role="img"][aria-label="HungerBytes"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const found = violations.map(
    (v) =>
      `${screen} · ${v.id}: ${v.help}\n    ${v.nodes
        .map((n) => `${n.target.join(" ")}  ${n.any[0]?.message ?? ""}`)
        .join("\n    ")}`,
  );
  expect.soft(found, found.join("\n")).toEqual([]);
}

/** Every button, link, input and switch a thumb can reach is 44 × 44 px or more (fix list, F14). */
async function tapTargets(page: Page, screen: string) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, [role=switch]")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false; // hidden
        // Inline links inside a sentence are exempt (WCAG 2.5.8).
        if (el.tagName === "A" && getComputedStyle(el).display === "inline") return false;
        // A file input hidden inside its label: the label is the target.
        if (el.classList.contains("sr-only")) return false;
        return r.width < 44 - 0.5 || r.height < 44 - 0.5;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        const name = el.getAttribute("aria-label") ?? el.textContent?.trim() ?? el.tagName;
        return `${name.slice(0, 40)} (${Math.round(r.width)}×${Math.round(r.height)})`;
      }),
  );
  expect.soft(small, `${screen}: small tap targets: ${small.join(", ")}`).toEqual([]);
}

async function phoneScreen(page: Page, screen: string) {
  await audit(page, screen);
  await tapTargets(page, screen);
}

async function orderAs(username: string, itemIds: string[]) {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  expect(res.status()).toBe(201);
  const { order } = (await res.json()) as { order: { id: string; pin: string } };
  await api.dispose();
  return order;
}

async function desk(browser: Browser, username: string) {
  const context = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Student ID or username").fill(username);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL("/login");
  return page;
}

test.describe("F14 · accessibility", () => {
  test.beforeEach(resetToday);

  test("landing and S1 log in", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await audit(page, "Landing");
    await page.goto("/login");
    await expect(page.getByLabel("Password")).toBeVisible();
    await phoneScreen(page, "S1");
    await page.getByRole("button", { name: "Forgot your password?" }).click();
    await expect(page.getByRole("region", { name: "Log-in help" })).toBeVisible();
    await phoneScreen(page, "S1 forgot password");
    await page.getByLabel("Student ID or username").fill("ama");
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await phoneScreen(page, "S1 error");
  });

  test("student: favourites on S2 and S3, sold out and off the menu", async ({ browser }) => {
    const api = await apiAs("ama");
    for (const id of ["kenkey", "chicken", "egg"]) await api.put(`/api/me/favourites/${id}`);
    await api.dispose();
    sql("UPDATE daily_stock SET sold_out = 1 WHERE item_id = 'chicken'");
    sql("UPDATE menu_items SET active = 0 WHERE id = 'egg'");
    await reloadHallmark();
    const ama = await signedInPage(browser, "ama");
    await expect(ama.getByRole("region", { name: "★ Your favourites" })).toBeVisible();
    await phoneScreen(ama, "S2 favourites");
    await ama.getByRole("button", { name: "Order from favourites" }).click();
    await expect(ama.getByRole("list", { name: "Favourites not on today's menu" })).toBeVisible();
    await phoneScreen(ama, "S3 favourites");
  });

  test("student: S2–S9, S5b and the come-now banner", async ({ browser }) => {
    addQueueFillers(4);
    sql("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'");
    await reloadHallmark();
    const ama = await signedInPage(browser, "ama");

    await expect(ama.getByText("Meal Plan balance")).toBeVisible();
    await expect(ama.getByText(/ahead|queue|wait|closed/i).first()).toBeVisible();
    await phoneScreen(ama, "S2");

    await ama.goto("/menu");
    await ama
      .getByRole("listitem")
      .filter({ hasText: "Jollof rice" })
      .getByRole("button", { name: "Add" })
      .click();
    await expect(ama.getByText(/left$/).first()).toBeVisible();
    await phoneScreen(ama, "S3");
    await ama.getByRole("searchbox", { name: "Search the menu" }).fill("pizza");
    await phoneScreen(ama, "S3 nothing found");
    await ama.getByRole("button", { name: "Clear search" }).click();

    await ama.getByRole("button", { name: /Review/ }).click();
    await expect(ama).toHaveURL("/review");
    await expect(ama.getByRole("button", { name: "Confirm order" })).toBeEnabled();
    await phoneScreen(ama, "S4");

    await ama.getByRole("button", { name: /Confirm/ }).click();
    await expect(ama).toHaveURL("/order");
    await expect(ama.getByText(/PIN/).first()).toBeVisible();
    await phoneScreen(ama, "S5");

    await ama.getByRole("button", { name: "Cancel order" }).click();
    await expect(ama.getByRole("dialog", { name: "Cancel this order?" })).toBeVisible();
    await phoneScreen(ama, "S5b");
    await ama.getByRole("button", { name: "Keep my order", exact: true }).click();

    await ama.getByRole("button", { name: "Edit order" }).click();
    await expect(ama).toHaveURL("/order/edit");
    await phoneScreen(ama, "S6");

    await ama.goto("/queue");
    await expect(ama.getByText("People ahead of you")).toBeVisible();
    await phoneScreen(ama, "S7");

    // The counter serves one: Ama is called.
    const [first] = sql<{ id: string }>("SELECT id FROM orders WHERE ticket = 1");
    const ben = await apiAs("ben");
    await ben.post(`/api/counter/orders/${first!.id}/charge`, { data: {} });
    await ben.dispose();
    await expect(ama.getByRole("alertdialog", { name: "It's your turn" })).toBeVisible();
    await phoneScreen(ama, "Come-now banner");
    await ama
      .getByRole("alertdialog", { name: "It's your turn" })
      .getByRole("button")
      .first()
      .click();

    // Order history: the list (S8) and one order (S9).
    await ama.goto("/history");
    await expect(ama.getByRole("list", { name: "Your orders" })).toBeVisible();
    await phoneScreen(ama, "S8");
    await ama.getByRole("list", { name: "Your orders" }).getByRole("link").first().click();
    await expect(ama.getByRole("region", { name: "Payment" })).toBeVisible();
    await phoneScreen(ama, "S9");
  });

  test("counter on a phone: every screen fits, and its buttons are there to tap", async ({
    browser,
  }) => {
    const order = await orderAs("esi", ["jollof", "chicken"]);
    const ben = await signedInPage(browser, "ben", {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await ben.evaluate(() => localStorage.setItem("hb_coupon_output", "pdf"));
    /** Nothing wider than the phone: no button pushed off the right edge. */
    const fits = async (screen: string) => {
      const over = await ben.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect.soft(over, `${screen} is ${over}px wider than the phone`).toBeLessThanOrEqual(0);
      await phoneScreen(ben, `${screen} (phone)`);
    };

    await fits("C1");
    await ben.getByLabel("Enter the student's order PIN").fill(order.pin);
    await ben.getByRole("button", { name: "Find order ↵" }).click();
    await expect(ben.getByRole("button", { name: /Charge GH₵ 30\.00/ })).toBeInViewport();
    await fits("C2");

    await ben.getByRole("button", { name: "Edit order (F4)" }).click();
    await ben.getByRole("button", { name: /Fried rice/ }).click();
    // A long menu pushes the order below: the bar at the bottom goes to it.
    await ben.getByRole("button", { name: "3 items · GH₵ 45.00 · Save ↓" }).click();
    await expect(ben.getByRole("button", { name: "Save changes ↵" })).toBeInViewport();
    await fits("C2 edit");
    await ben.getByRole("button", { name: "Save changes ↵" }).click();

    const download = ben.waitForEvent("download");
    await ben.getByRole("button", { name: /Charge GH₵ 45\.00/ }).click();
    await download;
    await fits("C3");
    await ben.getByRole("button", { name: "Next order ↵" }).click();

    await ben.getByRole("button", { name: "Walk-up order (F2)" }).click();
    await ben.getByRole("button", { name: /Coca-Cola/ }).click();
    await ben.getByRole("button", { name: "1 item · GH₵ 8.00 · Charge ↓" }).click();
    await expect(ben.getByRole("button", { name: /Charge GH₵ 8\.00 by cash/ })).toBeInViewport();
    await fits("C4");
    await ben.getByRole("button", { name: "Back (Esc)" }).click();

    await ben.getByRole("button", { name: "History (F6)" }).click();
    await ben
      .getByRole("button", { name: /^Order #/ })
      .first()
      .click();
    // Picking an order on a phone goes to its details, under the list.
    await expect(ben.getByRole("button", { name: "Close order details" })).toBeInViewport();
    await fits("C6");
  });

  test("counter: C1, C2, C3, C4, C5 and C6", async ({ browser }) => {
    const order = await orderAs("ama", ["jollof"]);
    const ben = await desk(browser, "ben");
    const pin = ben.getByLabel("Enter the student's order PIN");
    await expect(pin).toBeFocused();
    await audit(ben, "C1");

    await pin.fill("99999");
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("alert")).toBeVisible();
    await audit(ben, "C5 no order");

    await pin.fill(order.pin);
    await ben.keyboard.press("Enter");
    await expect(ben.getByText("Check the name with the student before charging")).toBeVisible();
    await audit(ben, "C2");

    await ben.waitForTimeout(1100);
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("status").filter({ hasText: /charged|Paid/ })).toBeVisible();
    await audit(ben, "C3");

    await ben.waitForTimeout(1100);
    await ben.keyboard.press("Enter");
    await expect(pin).toBeFocused();
    await ben.keyboard.press("F2");
    await expect(ben.getByRole("heading", { name: "Walk-up order" })).toBeVisible();
    await ben.keyboard.press("1");
    await audit(ben, "C4");

    await ben.keyboard.press("Escape");
    await expect(pin).toBeFocused();
    await ben.keyboard.press("F6");
    const paid = ben.getByRole("region", { name: "Paid orders" });
    await paid
      .getByRole("button", { name: /^Order #/ })
      .first()
      .click();
    await expect(ben.getByRole("complementary", { name: "Order details" })).toContainText(
      "Meal Plan",
    );
    await audit(ben, "C6");
  });

  test("kitchen K1 and admin A1", async ({ browser }) => {
    const akos = await desk(browser, "akos");
    await expect(akos.getByRole("heading", { name: "Food" })).toBeVisible();
    await audit(akos, "K1");
    await akos.getByRole("button", { name: "+ Add a dish" }).click();
    await audit(akos, "K1 add a dish");

    const admin = await desk(browser, "admin");
    await expect(admin.getByRole("listitem", { name: "Ama Mensah" })).toBeVisible();
    await audit(admin, "A1 people");
    const tab = (name: string) =>
      admin
        .getByRole("navigation", { name: "Admin sections" })
        .getByRole("link", { name: new RegExp(`^${name}`) });
    await tab("Queue settings").click();
    await expect(admin.getByRole("heading", { name: "Queue and expiry" })).toBeVisible();
    await audit(admin, "A1 queue settings");
    await tab("Timing log").click();
    await expect(admin.getByRole("link", { name: "Export timing log (CSV)" })).toBeVisible();
    await audit(admin, "A1 timing log");
    await tab("Menu").click();
    await expect(tab("Menu")).toHaveAttribute("aria-current", "page");
    await expect(admin.getByRole("listitem", { name: "Jollof rice" })).toBeVisible();
    await audit(admin, "A1 menu");
    await admin.getByRole("button", { name: "+ Add a dish" }).click();
    await audit(admin, "A1 add a dish");
  });
});

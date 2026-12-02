import { expect, test, type Browser, type Page } from "@playwright/test";
import { apiAs, resetToday, signedInPage, sql } from "./helpers";

/** The counter cancels an unpaid order (C2), or refunds a paid one (C6) when someone comes back. */

test.use({ viewport: { width: 1100, height: 700 }, isMobile: false, hasTouch: false });

type Order = { id: string; pin: string; ticket: number };

async function orderAs(username: string, itemIds: string[]): Promise<Order> {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  expect(res.status()).toBe(201);
  const { order } = (await res.json()) as { order: Order };
  await api.dispose();
  return order;
}

async function counter(browser: Browser): Promise<Page> {
  const ben = await signedInPage(browser, "ben");
  await ben.getByLabel("Enter the student's order PIN").click();
  return ben;
}

const phone = (browser: Browser, username: string) =>
  signedInPage(browser, username, { viewport: { width: 390, height: 800 }, isMobile: true });

test.describe("Counter · cancel and refund", () => {
  test.beforeEach(resetToday);

  test("a paid order is refunded from the history: Meal Plan back, food back on sale", async ({
    browser,
  }) => {
    const ama = await orderAs("ama", ["jollof"]);
    const api = await apiAs("ben");
    expect((await api.post(`/api/counter/orders/${ama.id}/charge`, { data: {} })).status()).toBe(
      200,
    );
    await api.dispose();
    const left = () =>
      sql<{ n: number }>(
        "SELECT portions_left AS n FROM daily_stock WHERE item_id = 'jollof' ORDER BY date DESC LIMIT 1",
      )[0]!.n;
    const before = left();
    const amaPhone = await phone(browser, "ama");

    const ben = await counter(browser);
    await ben.keyboard.press("F6");
    const table = ben.getByRole("region", { name: "Paid orders" });
    await table.getByRole("button", { name: `Order #${ama.ticket}` }).click();
    const details = ben.getByRole("complementary", { name: "Order details" });
    await details.getByRole("button", { name: "Cancel and refund…" }).click();

    // The check: what goes back, and the cashier must say whether the food was handed over.
    const check = details.getByRole("alertdialog");
    await expect(check).toContainText(`Cancel order #${ama.ticket} and refund GH₵ 15.00`);
    await expect(check).toContainText("GH₵ 15.00 goes back on the Meal Plan");
    await expect(check).toContainText("Take back the coupon.");
    await expect(check.getByRole("button", { name: "Keep order (Esc)" })).toBeFocused();
    const yes = check.getByRole("button", { name: "Yes, refund GH₵ 15.00" });
    await expect(yes).toBeDisabled();

    // Esc keeps the order (and stays on C6).
    await ben.keyboard.press("Escape");
    await expect(check).toBeHidden();
    await details.getByRole("button", { name: "Cancel and refund…" }).click();
    await check.getByLabel("No: put it back on sale").check();
    await yes.click();

    await expect(details.getByRole("status")).toContainText(`Order #${ama.ticket} refunded.`);
    await expect(details.getByRole("status")).toContainText("The food is back on sale.");
    await expect(details).toContainText("Refunded");
    await expect(details.getByRole("button", { name: /coupon again/ })).toHaveCount(0);
    await expect(table).toContainText("Refunded");
    const totals = ben.getByRole("region", { name: "Totals" });
    await expect(totals).toContainText("0 · GH₵ 0.00");
    await expect(totals).toContainText(/Refunded · Today\s*1 · GH₵ 15\.00/);
    expect(left()).toBe(before + 1);

    // Ama's phone says so; her history shows it.
    await expect(amaPhone.getByText(/cancelled at the counter and refunded/)).toBeVisible();
    await amaPhone.goto("/history");
    await expect(amaPhone.getByRole("list", { name: "Your orders" })).toContainText("Refunded");

    // The PIN no longer works at the counter.
    await ben.keyboard.press("Escape");
    await ben.getByLabel("Enter the student's order PIN").click();
    await ben.keyboard.type(ama.pin);
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("alert")).toContainText("was refunded at");
  });

  test("an unpaid order is cancelled at the desk; Enter does not charge while asking", async ({
    browser,
  }) => {
    const kofi = await orderAs("kofi", ["egg"]);
    const kofiPhone = await phone(browser, "kofi");
    const ben = await counter(browser);
    await ben.keyboard.type(kofi.pin);
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("region", { name: "Student" })).toContainText("Kofi");

    await ben.getByRole("button", { name: "Cancel order" }).click();
    const ask = ben.getByRole("alertdialog");
    await expect(ask).toContainText(`Cancel order #${kofi.ticket} for Kofi`);
    await ben.waitForTimeout(1100); // past the Enter grace
    await ben.keyboard.press("Enter");
    await expect(ask).toBeVisible();
    expect(sql(`SELECT status FROM orders WHERE id = '${kofi.id}'`)).toEqual([
      { status: "CALLED" },
    ]);

    await ask.getByRole("button", { name: "Yes, cancel order" }).click();
    await expect(ben.getByRole("status")).toContainText(`Order #${kofi.ticket} cancelled`);
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeVisible();
    expect(sql(`SELECT status FROM orders WHERE id = '${kofi.id}'`)).toEqual([
      { status: "CANCELLED" },
    ]);
    await expect(kofiPhone.getByText("Order cancelled. Nothing was charged.")).toBeVisible();
  });
});

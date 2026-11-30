import { expect, test, type Browser, type Page } from "@playwright/test";
import { apiAs, resetToday, signedInPage, sql } from "./helpers";

// The counter is the existing Hallmark desktop.
test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

/** Ben at the counter, with window.print counted instead of opening a dialog. */
async function counter(browser: Browser): Promise<Page> {
  const ben = await signedInPage(browser, "ben");
  await ben.evaluate(() => {
    (window as unknown as { prints: number }).prints = 0;
    window.print = () => {
      (window as unknown as { prints: number }).prints++;
    };
  });
  return ben;
}

const left = (id: string) =>
  sql<{ n: number }>(
    `SELECT portions_left AS n FROM daily_stock WHERE item_id = '${id}' ORDER BY date DESC LIMIT 1`,
  )[0]!.n;

test.describe("F12 · walk-up orders", () => {
  test.beforeEach(resetToday);

  test("F2, number keys and tiles, × to remove, cash toggle; K1 counts go down and the coupon says Walk-up · Cash", async ({
    browser,
  }) => {
    const jollofStart = left("jollof");
    const cokeStart = left("coke");
    const akos = await signedInPage(browser, "akos");
    const k1Jollof = akos.getByRole("listitem").filter({ hasText: "Jollof rice" });
    await expect(k1Jollof).toContainText(`${jollofStart} left`);

    const ben = await counter(browser);
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeFocused();
    // F2, then 1 (the first dish: Jollof rice) twice the moment C4 shows: the
    // menu is already loaded, so no key press is lost.
    await ben.keyboard.press("F2");
    await expect(ben.getByRole("heading", { name: "Walk-up order" })).toBeVisible();
    await ben.keyboard.press("1");
    await ben.keyboard.press("1");
    const dishes = ben.getByRole("region", { name: "Dishes" });
    const summary = ben.getByRole("complementary", { name: "Summary" });
    await expect(summary).toContainText("Jollof rice ×2");
    await dishes.getByRole("button", { name: /^Water 0\.5 L/ }).click();
    await expect(summary).toContainText("Jollof rice ×2");
    await expect(summary).toContainText("Water 0.5 L ×1");
    await expect(dishes.getByRole("button", { name: /^Jollof rice/ })).toContainText(
      `${jollofStart - 2} left`,
    );

    // × takes the water off; add a Coca-Cola instead.
    await summary.getByRole("button", { name: "Remove Water 0.5 L" }).click();
    await expect(summary).not.toContainText("Water");
    await dishes.getByRole("button", { name: /^Coca-Cola/ }).click();
    await expect(summary.getByText("Total")).toBeVisible();

    // The toggle: the button names the method.
    const charge = summary.getByRole("button", { name: /^Charge GH₵ 38\.00 by/ });
    await expect(charge).toHaveText("Charge GH₵ 38.00 by cash ↵");
    await summary.getByRole("radio", { name: /Mobile money/ }).click();
    await expect(summary.getByRole("radio", { name: /Mobile money/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(charge).toHaveText("Charge GH₵ 38.00 by mobile money ↵");
    await ben.keyboard.press("c");
    await expect(summary.getByRole("radio", { name: /Cash/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(charge).toHaveText("Charge GH₵ 38.00 by cash ↵");

    // Enter charges and prints.
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("status")).toHaveText("Paid GH₵ 38.00 by cash");
    const coupon = ben.getByLabel("Coupon preview");
    await expect(coupon).toContainText("Walk-up · Cash");
    await expect(coupon).toContainText("Payment: Cash (full amount)");
    await expect(coupon.getByRole("row", { name: "Jollof rice 2 30.00" })).toBeVisible();
    await expect(coupon.getByRole("row", { name: "Coca-Cola 1 8.00" })).toBeVisible();
    await expect(coupon.getByRole("row", { name: "Total 38.00" })).toBeVisible();
    await expect
      .poll(() => ben.evaluate(() => (window as unknown as { prints: number }).prints))
      .toBe(1);

    // The kitchen sees the counts go down, live.
    await expect(k1Jollof).toContainText(`${jollofStart - 2} left`);
    expect(left("jollof")).toBe(jollofStart - 2);
    expect(left("coke")).toBe(cokeStart - 1);
    const [order] = sql<{ status: string; user_id: string | null; payment_method: string }>(
      "SELECT status, user_id, payment_method FROM orders",
    );
    expect(order).toEqual({ status: "PAID", user_id: null, payment_method: "cash" });
    expect(sql("SELECT event FROM timing_log ORDER BY id")).toEqual([
      { event: "charged" },
      { event: "printed" },
    ]);

    // Next order: back to an empty PIN field.
    await ben.waitForTimeout(1100);
    await ben.keyboard.press("Enter");
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeFocused();
  });

  test("a dish the kitchen marks sold out can't be added; Esc goes back to C1", async ({
    browser,
  }) => {
    const ben = await counter(browser);
    await ben.getByRole("button", { name: "Walk-up order (F2)" }).click();
    const redred = ben.getByRole("button", { name: /^Red red/ });
    await expect(redred).toBeEnabled();

    const akos = await apiAs("akos");
    await akos.post("/api/kitchen/stock/redred", { data: { action: "soldOut" } });
    await akos.dispose();
    await expect(redred).toBeDisabled();
    await expect(redred).toContainText("Sold out");

    await ben.keyboard.press("Escape");
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeFocused();
  });
});

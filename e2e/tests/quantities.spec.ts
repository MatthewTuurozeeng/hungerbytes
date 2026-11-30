import { expect, test, type Page } from "@playwright/test";
import { reloadHallmark, resetToday, signedInPage, sql } from "./helpers";

const dish = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

test.describe("Quantities: more than one portion of a dish", () => {
  test.beforeEach(resetToday);

  test("Esi orders 2 fufu and 3 waters with − n +; the counter adds a second chicken thigh", async ({
    browser,
  }) => {
    const esi = await signedInPage(browser, "esi");
    await esi.goto("/menu");

    await dish(esi, "Fufu").getByRole("button", { name: "Add" }).click();
    await esi.getByRole("button", { name: "One more Fufu" }).click();
    await dish(esi, "Water 0.5 L").getByRole("button", { name: "Add" }).click();
    await esi.getByRole("button", { name: "One more Water 0.5 L" }).click();
    await esi.getByRole("button", { name: "One more Water 0.5 L" }).click();
    // One too many, then back down.
    await esi.getByRole("button", { name: "One more Water 0.5 L" }).click();
    await esi.getByRole("button", { name: "One less Water 0.5 L" }).click();
    await expect(esi.getByRole("group", { name: "Water 0.5 L portions" })).toContainText("3");
    await expect(esi.getByRole("group", { name: "Fufu portions" })).toContainText("2");

    // GH₵ 20 × 2 + GH₵ 2 × 3 = GH₵ 46.00
    await esi.getByRole("button", { name: /5 items · GH₵ 46\.00 · Review/ }).click();
    const items = esi.getByRole("region", { name: "Items" });
    await expect(items).toContainText("Fufu ×2");
    await expect(items).toContainText("GH₵ 40.00");
    await expect(items).toContainText("Water 0.5 L ×3");
    await expect(items).toContainText("GH₵ 6.00");
    await esi.getByRole("button", { name: "Confirm order" }).click();
    await expect(esi).toHaveURL("/order");
    await expect(esi.getByRole("region", { name: "Items" })).toContainText("Fufu×2");

    const { id, pin } = sql<{ id: string; pin: string }>(
      "SELECT id, pin FROM orders WHERE user_id = 'u_esi'",
    )[0]!;
    expect(
      sql(`SELECT item_id, qty FROM order_items WHERE order_id = '${id}' ORDER BY item_id`),
    ).toEqual([
      { item_id: "fufu", qty: 2 },
      { item_id: "water_small", qty: 3 },
    ]);

    // The counter: a second chicken thigh, at the desk.
    // The counter is a desktop.
    const ben = await signedInPage(browser, "ben", {
      viewport: { width: 1100, height: 640 },
      isMobile: false,
      hasTouch: false,
    });
    await ben.evaluate(() => {
      window.print = () => undefined;
    });
    // Esi's phone is the window in front, so click into the PIN field first.
    await ben.getByLabel("Enter the student's order PIN").click();
    await ben.keyboard.type(pin);
    await ben.keyboard.press("Enter");
    const c2 = ben.getByRole("region", { name: "Items" });
    await expect(c2).toContainText("Fufu ×2");
    await expect(c2).toContainText("Water 0.5 L ×3");
    await ben.keyboard.press("F4");
    const dishes = ben.getByRole("region", { name: "Dishes" });
    await dishes.getByRole("button", { name: /Chicken thigh/ }).click();
    await dishes.getByRole("button", { name: /Chicken thigh/ }).click();
    const summary = ben.getByRole("complementary", { name: "Order" });
    await expect(summary).toContainText("Chicken thigh ×2 · new");
    await summary.getByRole("button", { name: "One less Water 0.5 L" }).click();
    // 40 + 4 + 30 = GH₵ 74.00
    await expect(summary).toContainText(/New total\s*GH₵ 74\.00/);
    await ben.keyboard.press("Enter");
    await expect(c2).toContainText("Chicken thigh ×2");
    await expect(c2).toContainText("Water 0.5 L ×2");
    await expect(c2).toContainText(/Total\s*GH₵ 74\.00/);

    // Esi's phone shows the change.
    await expect(esi.getByRole("region", { name: "Items" })).toContainText("Chicken thigh×2");

    await ben.waitForTimeout(1000);
    await ben.keyboard.press("Enter");
    await expect(ben.getByText("Meal Plan charged GH₵ 74.00")).toBeVisible();
    const coupon = ben.getByLabel("Coupon preview");
    await expect(coupon.getByRole("row", { name: "Fufu 2 40.00" })).toBeVisible();
    await expect(coupon.getByRole("row", { name: "Chicken thigh 2 30.00" })).toBeVisible();
  });

  test("+ stops at what is left", async ({ browser }) => {
    sql("UPDATE daily_stock SET portions_left = 2 WHERE item_id = 'egg'");
    await reloadHallmark(); // Hallmark reads the count again.
    const esi = await signedInPage(browser, "esi");
    await esi.goto("/menu");
    await dish(esi, "Boiled egg").getByRole("button", { name: "Add" }).click();
    await esi.getByRole("button", { name: "One more Boiled egg" }).click();
    await expect(esi.getByRole("button", { name: "One more Boiled egg" })).toBeDisabled();
  });
});

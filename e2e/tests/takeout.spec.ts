import { expect, test, type Page } from "@playwright/test";
import { resetToday, signedInPage, sql } from "./helpers";

const dish = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

test.describe("Takeout: paper bag and takeaway container", () => {
  test.beforeEach(resetToday);

  test("on S4 a student adds a paper bag and a takeaway container, GH₵ 2.00 each; the kitchen counts them", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    await dish(ama, "Jollof rice").getByRole("button", { name: "Add" }).click();
    await ama.getByRole("button", { name: /1 item · GH₵ 15\.00 · Review/ }).click();

    const items = ama.getByRole("region", { name: "Items" });
    const takeout = ama.getByRole("region", { name: "Taking it away?" });
    await takeout.getByRole("button", { name: /\+ Paper bag/ }).click();
    await takeout.getByRole("button", { name: /\+ Takeaway container/ }).click();
    await expect(takeout.getByRole("button", { name: /✓ Paper bag/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(items).toContainText("Paper bag");
    await expect(items).toContainText("Takeaway container");
    await expect(items).toContainText("GH₵ 19.00");

    // Tap again to take the container off; and back on.
    await takeout.getByRole("button", { name: /✓ Takeaway container/ }).click();
    await expect(items).not.toContainText("Takeaway container");
    await expect(items).toContainText("GH₵ 17.00");
    await takeout.getByRole("button", { name: /\+ Takeaway container/ }).click();
    await expect(items).toContainText("GH₵ 19.00");

    await ama.getByRole("button", { name: "Confirm order" }).click();
    await expect(ama).toHaveURL("/order");
    const lines = sql<{ item_id: string; price_pesewas: number }>(
      "SELECT item_id, price_pesewas FROM order_items ORDER BY item_id",
    );
    expect(lines).toEqual([
      { item_id: "jollof", price_pesewas: 1500 },
      { item_id: "paper_bag", price_pesewas: 200 },
      { item_id: "plate", price_pesewas: 200 },
    ]);

    // The kitchen's counts go down like any dish.
    const akos = await signedInPage(browser, "akos");
    await expect(dish(akos, "Paper bag")).toContainText("199 left");
  });
});

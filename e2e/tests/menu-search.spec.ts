import { expect, test, type Page } from "@playwright/test";
import { resetToday, signedInPage } from "./helpers";

const dish = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });
const section = (page: Page, name: string) =>
  page.getByRole("group", { name: "Menu sections" }).getByRole("button", { name, exact: true });

test.describe("Finding a dish on the menu", () => {
  test.beforeEach(resetToday);

  test("search finds dishes by name as Ama types, forgives a slip, and keeps her cart", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    const search = ama.getByRole("searchbox", { name: "Search the menu" });
    await expect(dish(ama, "Banku")).toBeVisible();

    await search.fill("jol");
    await expect(ama.getByRole("listitem")).toHaveCount(1);
    await expect(ama.getByRole("status")).toHaveText('1 match for "jol"');
    await dish(ama, "Jollof rice").getByRole("button", { name: "Add" }).click();

    // Another search: the cart and the balance are still there.
    await search.fill("cocacola");
    await expect(dish(ama, "Coca-Cola")).toBeVisible();
    await expect(dish(ama, "Jollof rice")).toHaveCount(0);
    await expect(ama.getByRole("button", { name: /1 item · GH₵ 15\.00 · Review/ })).toBeVisible();

    await search.fill("jolof");
    await expect(ama.getByRole("status")).toHaveText(
      'No exact match for "jolof". Closest on the menu:',
    );
    await expect(dish(ama, "Jollof rice")).toBeVisible();

    // Nothing found says so and offers the way back.
    await search.fill("pizza");
    await expect(ama.getByText('Nothing on today\'s menu matches "pizza".')).toBeVisible();
    await ama.getByRole("button", { name: "Show the whole menu" }).click();
    await expect(search).toHaveValue("");
    await expect(dish(ama, "Banku")).toBeVisible();

    await search.fill("water");
    await ama.getByRole("button", { name: "Clear search" }).click();
    await expect(search).toBeFocused();
    await expect(dish(ama, "Banku")).toBeVisible();
    await search.fill("water");
    await search.press("Escape");
    await expect(search).toHaveValue("");
  });

  test("section buttons stay in view, start the list at the top, and end a search", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    await expect(section(ama, "All")).toHaveAttribute("aria-pressed", "true");
    await dish(ama, "Takeaway container").scrollIntoViewIfNeeded();
    await expect(section(ama, "Drinks")).toBeInViewport();

    await section(ama, "Drinks").click();
    await expect(section(ama, "Drinks")).toHaveAttribute("aria-pressed", "true");
    await expect(dish(ama, "Malta Guinness")).toBeInViewport();
    await expect(dish(ama, "Banku")).toHaveCount(0);
    await expect(dish(ama, "Water 0.5 L")).toBeInViewport();

    // Searching looks through every section, not only Drinks.
    const search = ama.getByRole("searchbox", { name: "Search the menu" });
    await search.fill("banku");
    await expect(dish(ama, "Banku")).toBeVisible();
    await expect(section(ama, "Drinks")).toHaveAttribute("aria-pressed", "false");
    await section(ama, "Food").click();
    await expect(search).toHaveValue("");
    await expect(dish(ama, "Jollof rice")).toBeVisible();
  });

  test("editing an order has the same search", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    await dish(ama, "Jollof rice").getByRole("button", { name: "Add" }).click();
    await ama.getByRole("button", { name: /Review/ }).click();
    await ama.getByRole("button", { name: "Confirm order" }).click();
    await ama.getByRole("button", { name: "Edit order" }).click();
    await ama.getByRole("searchbox", { name: "Search the menu" }).fill("boiled");
    await dish(ama, "Boiled egg").getByRole("button", { name: "Add" }).click();
    await expect(ama.getByRole("region", { name: "New total" })).toContainText("GH₵ 20.00");
    await ama.getByRole("button", { name: "Save changes" }).click();
    await expect(ama).toHaveURL("/order");
    await expect(ama.getByRole("region", { name: "Items" })).toContainText("Boiled egg");
  });

  test("a focused Add is never under the bar at the top", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    await dish(ama, "Takeaway container").getByRole("button", { name: "Add" }).focus();
    for (let i = 0; i < 12; i++) {
      await ama.keyboard.press("Shift+Tab");
      const covered = await ama.evaluate(() => {
        const el = document.activeElement!;
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !el.contains(at);
      });
      expect(covered).toBe(false);
    }
  });
});

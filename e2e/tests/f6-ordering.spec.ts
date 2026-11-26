import { expect, test, type Page } from "@playwright/test";
import { apiAs, resetToday, signedInPage } from "./helpers";

const dish = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

async function addToCart(page: Page, ...names: string[]) {
  await page.goto("/menu");
  for (const name of names) {
    await dish(page, name).getByRole("button", { name: "Add" }).click();
    await expect(dish(page, name).getByRole("button", { name: "Added ✓" })).toBeVisible();
  }
}

test.describe("F6 · ordering: cart, review, confirm, PIN", () => {
  test.beforeEach(resetToday);

  test("Ama orders jollof and chicken and gets a PIN", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    await addToCart(ama, "Jollof rice", "Fried chicken");

    // GH₵ 30 spent: the chip says so, and the egg cannot be added (fix 7).
    await expect(ama.getByText("GH₵ 0.00 left")).toBeVisible();
    await expect(dish(ama, "Boiled egg").getByRole("button", { name: "Add" })).toBeDisabled();
    await expect(dish(ama, "Boiled egg")).toContainText("Not enough balance");

    await ama.getByRole("button", { name: /2 items · GH₵ 30\.00 · Review/ }).click();
    await expect(ama).toHaveURL("/review");
    await expect(ama.getByRole("region", { name: "Items" })).toContainText("GH₵ 30.00");
    await expect(ama.getByRole("region", { name: "Balance" })).toContainText("GH₵ 0.00");
    await expect(ama.getByText("Each item is one portion")).toBeVisible();

    // Back keeps the cart (fix 1).
    await ama.getByRole("link", { name: "Back" }).click();
    await expect(dish(ama, "Fried chicken").getByRole("button", { name: "Added ✓" })).toBeVisible();
    await ama.getByRole("button", { name: /Review/ }).click();

    await ama.getByRole("button", { name: "Confirm order" }).click();
    await expect(ama).toHaveURL("/order");
    const pin = ama.getByRole("region", { name: "Your order PIN" });
    await expect(pin).toContainText(/\d{3} \d{2}/);
    await expect(ama.getByText("Charged to your Meal Plan at the counter")).toBeVisible();
    await expect(ama.getByText(/Held until \d\d:\d\d/)).toBeVisible();

    // The PIN survives a reload, and S2 links back to it.
    const shown = await pin.textContent();
    await ama.reload();
    await expect(pin).toHaveText(shown!);
    await ama.goto("/");
    await expect(ama.getByRole("button", { name: /View my order · PIN/ })).toBeVisible();
  });

  test("two students confirm the last chicken: one succeeds, the other keeps the cart", async ({
    browser,
  }) => {
    const kitchen = await apiAs("akos");
    await kitchen.post("/api/kitchen/stock/chicken", { data: { action: "set", count: 1 } });
    await kitchen.dispose();

    const esi = await signedInPage(browser, "esi");
    const kofi = await signedInPage(browser, "kofi");
    for (const page of [esi, kofi]) {
      await addToCart(page, "Fried chicken");
      await page.getByRole("button", { name: /Review/ }).click();
      await expect(page.getByRole("button", { name: "Confirm order" })).toBeEnabled();
    }

    // If one confirm lands first, the live stock update can reach the other phone
    // before its click: Confirm is then disabled with "just sold out". That is a
    // correct outcome too, so a click that can't happen is not a failure.
    const confirm = (page: Page) =>
      page
        .getByRole("button", { name: "Confirm order" })
        .click({ timeout: 3000 })
        .catch(() => undefined);
    await Promise.all([confirm(esi), confirm(kofi)]);

    const outcome = async (page: Page) => {
      await expect(page.getByText(/Order confirmed|just sold out/).first()).toBeVisible();
      return page.url().endsWith("/order") ? "won" : "lost";
    };
    const results = [await outcome(esi), await outcome(kofi)];
    expect(results.sort()).toEqual(["lost", "won"]);

    const loser = esi.url().endsWith("/review") ? esi : kofi;
    await expect(loser).toHaveURL("/review");
    await expect(loser.getByRole("alert")).toContainText("Fried chicken just sold out");
    // The cart is kept: chicken is still listed, with Remove.
    await expect(loser.getByRole("region", { name: "Items" })).toContainText("Fried chicken");
    await expect(loser.getByRole("button", { name: "Remove" })).toBeVisible();
  });

  test("a second order the same day is not possible", async ({ browser }) => {
    const esi = await signedInPage(browser, "esi");
    await addToCart(esi, "Boiled egg");
    await esi.getByRole("button", { name: /Review/ }).click();
    await esi.getByRole("button", { name: "Confirm order" }).click();
    await expect(esi).toHaveURL("/order");

    await esi.goto("/menu");
    await expect(esi.getByText("You already have an order today")).toBeVisible();
    await expect(esi.getByRole("button", { name: "Add" })).toHaveCount(0);
  });
});

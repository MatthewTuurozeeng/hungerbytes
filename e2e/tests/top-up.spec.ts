import { expect, test, type Page } from "@playwright/test";
import { resetToday, signedInPage } from "./helpers";

const dish = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

/**
 * Mixed payment: Ama has GH₵ 30.00 left and wants GH₵ 35.00 of food. The Meal
 * Plan pays GH₵ 30.00 and she pays GH₵ 5.00 in cash at the counter: one order,
 * one coupon, and the day's records split it the same way (no staff coupons).
 */
test.describe("top-up: Meal Plan first, cash or MoMo for the rest", () => {
  test.beforeEach(resetToday);

  test("Ama orders past her balance, picks cash, and the counter takes Meal Plan 30 + cash 5", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    for (const name of ["Jollof rice", "Chicken thigh", "Boiled egg"]) {
      await dish(ama, name).getByRole("button", { name: "Add" }).click();
    }
    await expect(ama.getByText("GH₵ 0.00 left · +GH₵ 5.00")).toBeVisible();
    await ama.getByRole("button", { name: /3 items · GH₵ 35\.00 · Review/ }).click();

    // S4: the split, and Confirm waits for cash or MoMo.
    const balance = ama.getByRole("region", { name: "Balance" });
    await expect(balance).toContainText("Meal Plan paysGH₵ 30.00");
    await expect(balance).toContainText("Cash or MoMo at the counterGH₵ 5.00");
    const confirm = ama.getByRole("button", { name: "Confirm order" });
    await expect(confirm).toBeDisabled();
    await ama.getByRole("radio", { name: "Cash" }).click();
    await expect(ama.getByRole("radio", { name: "✓ Cash" })).toBeChecked();
    await expect(balance).toContainText("Cash at the counterGH₵ 5.00");
    await confirm.click();

    // S5: what goes on the Meal Plan, and what to bring.
    await expect(ama).toHaveURL("/order");
    const items = ama.getByRole("region", { name: "Items" });
    await expect(items).toContainText("Charged to your Meal Plan at the counterGH₵ 30.00");
    await expect(items).toContainText("Pay by Cash at the counterGH₵ 5.00");
    const pin = (await ama.getByRole("region", { name: "Your order PIN" }).textContent())!
      .replace(/\D/g, "")
      .slice(-5);

    // C2 starts on her choice: one Enter charges.
    const ben = await signedInPage(browser, "ben", {
      viewport: { width: 1100, height: 640 },
      isMobile: false,
      hasTouch: false,
    });
    await ben.evaluate(() => localStorage.setItem("hb_coupon_output", "pdf"));
    await ben.getByLabel("Enter the student's order PIN").fill(pin);
    await ben.getByRole("button", { name: "Find order ↵" }).click();
    await expect(ben.getByText("Meal Plan GH₵ 30.00 + Cash GH₵ 5.00")).toBeVisible();
    await expect(ben.getByRole("radio", { name: /Pay GH₵ 5\.00 by cash/ })).toBeChecked();
    const download = ben.waitForEvent("download");
    await ben.getByRole("button", { name: /Charge/ }).click();
    await download;

    // C3 and the coupon: Meal Plan 30, cash 5.
    await expect(ben.getByText("Meal Plan charged GH₵ 30.00")).toBeVisible();
    await expect(ben.getByText("+ GH₵ 5.00 top-up paid by cash")).toBeVisible();

    // C6: the day's records split it the same way.
    await ben.getByRole("button", { name: "Next order ↵" }).click();
    await ben.getByRole("button", { name: "History (F6)" }).click();
    const totals = ben.getByRole("region", { name: "Totals" });
    await expect(totals.getByText(/^Meal Plan ·/).locator("..")).toContainText("GH₵ 30.00");
    await expect(totals.getByText(/^Cash ·/).locator("..")).toContainText("GH₵ 5.00");
    await expect(ben.getByRole("row", { name: /Meal Plan \+ Cash GH₵ 5\.00/ })).toBeVisible();
  });
});

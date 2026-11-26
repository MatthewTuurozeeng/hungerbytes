import { expect, test, type Page } from "@playwright/test";
import { apiAs, resetToday, signedInPage, sql } from "./helpers";

type Order = { id: string; pin: string };

// The counter is the existing Hallmark desktop.
test.use({ viewport: { width: 1100, height: 640 }, isMobile: false, hasTouch: false });

async function orderAs(username: string, itemIds: string[]): Promise<Order> {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  expect(res.status()).toBe(201);
  const { order } = (await res.json()) as { order: Order };
  await api.dispose();
  return order;
}

/** Ben at the counter, with window.print counted instead of opening a dialog. */
async function counter(browser: Parameters<typeof signedInPage>[0]): Promise<Page> {
  const ben = await signedInPage(browser, "ben");
  await ben.evaluate(() => {
    (window as unknown as { prints: number }).prints = 0;
    window.print = () => {
      (window as unknown as { prints: number }).prints++;
    };
  });
  return ben;
}
const prints = (page: Page) =>
  page.evaluate(() => (window as unknown as { prints: number }).prints);

test.describe("F8 · counter: find, check, charge, print", () => {
  test.beforeEach(resetToday);

  test("PIN → Enter → Enter prints a coupon; Enter twice quickly charges once", async ({
    browser,
  }) => {
    const ama = await orderAs("ama", ["jollof", "chicken"]);
    const ben = await counter(browser);

    const pin = ben.getByLabel("Enter the student's order PIN");
    await expect(pin).toBeFocused();
    await ben.keyboard.type(ama.pin);
    await expect(pin).toHaveValue(`${ama.pin.slice(0, 3)} ${ama.pin.slice(3)}`);
    await ben.keyboard.press("Enter");

    // C2: name, ID, balance, items.
    await expect(ben.getByRole("region", { name: "Student" })).toContainText(
      "Ama Mensah · ID ••••2026",
    );
    await expect(ben.getByRole("region", { name: "Meal Plan balance" })).toContainText(
      "GH₵ 30.00 · enough ✓",
    );
    await expect(ben.getByText("Check the name with the student before charging.")).toBeVisible();

    // An Enter right away is ignored (fix 10).
    await ben.keyboard.press("Enter");
    await ben.waitForTimeout(300);
    await expect(
      ben.getByRole("button", { name: /Charge GH₵ 30\.00 and print coupon/ }),
    ).toBeVisible();

    await ben.waitForTimeout(800);
    await ben.keyboard.press("Enter");
    await ben.keyboard.press("Enter");

    // C3 (the second Enter must not skip past it: it arrives before C3 does).
    await expect(ben.getByText("Meal Plan charged GH₵ 30.00")).toBeVisible();
    await expect(ben.getByText(/New balance: GH₵ 0\.00/)).toBeVisible();
    const coupon = ben.getByLabel("Coupon preview");
    await expect(coupon).toContainText("HALLMARK COUPON");
    await expect(coupon).toContainText("Jollof rice ×1");
    await expect(coupon).toContainText("1 portion per item");
    await expect.poll(() => prints(ben)).toBe(1);

    const charges = sql<{ n: number }>(
      `SELECT count(*) AS n FROM meal_plan_charges WHERE order_id = '${ama.id}'`,
    );
    expect(charges[0]!.n).toBe(1);
    await expect
      .poll(() =>
        sql<{ event: string }>(
          `SELECT event FROM timing_log WHERE order_id = '${ama.id}' ORDER BY id`,
        ).map((r) => r.event),
      )
      .toEqual(["pin_typed", "found", "charged", "printed"]);

    // F5 reprints (and doesn't reload the page); Enter → next order.
    await ben.keyboard.press("F5");
    await expect.poll(() => prints(ben)).toBe(2);
    await expect(ben.getByText("Coupon sent to printer again.")).toBeVisible();
    await ben.waitForTimeout(1000);
    await ben.keyboard.press("Enter");
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeFocused();
    await expect(ben.getByLabel("Enter the student's order PIN")).toHaveValue("");

    // Typing the same PIN again: already paid.
    await ben.keyboard.type(ama.pin);
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("alert")).toContainText("was already paid at");
  });

  test("an unknown PIN points to F3; F3 finds Kofi by name", async ({ browser }) => {
    await orderAs("kofi", ["egg"]);
    const ben = await counter(browser);

    await ben.keyboard.type("99999");
    await ben.keyboard.press("Enter");
    const alert = ben.getByRole("alert");
    await expect(alert).toContainText("No active order with PIN 999 99");
    await expect(alert).toContainText("Nothing has been charged. Or press F3 to find by name.");

    await ben.keyboard.press("F3");
    await ben.getByLabel("Student name or ID").fill("kofi");
    await ben.keyboard.press("Enter");
    await ben.getByRole("button", { name: /Kofi Boateng/ }).click();
    await expect(ben.getByRole("region", { name: "Student" })).toContainText("Kofi Boateng");

    await ben.keyboard.press("Escape");
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeVisible();
  });

  test("balance too low: remove an item, then charge (fix 13)", async ({ browser }) => {
    const esi = await orderAs("esi", ["banku", "fish", "egg"]); // GH₵ 75.00
    sql("UPDATE meal_plan_accounts SET balance_pesewas = 7000 WHERE user_id = 'u_esi'");
    const ben = await counter(browser);

    await ben.keyboard.type(esi.pin);
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("region", { name: "Meal Plan balance" })).toContainText(
      "GH₵ 70.00 · GH₵ 5.00 short",
    );
    await expect(ben.getByRole("radio", { name: "Pay GH₵ 5.00 by cash" })).toBeVisible();
    await expect(ben.getByRole("button", { name: /Charge/ })).toBeDisabled();

    await ben.getByRole("button", { name: "Remove Boiled egg" }).click();
    await expect(ben.getByRole("region", { name: "Meal Plan balance" })).toContainText("enough ✓");
    await ben.getByRole("button", { name: "Charge GH₵ 70.00 and print coupon ↵" }).click();
    await expect(ben.getByText("Meal Plan charged GH₵ 70.00")).toBeVisible();
    await expect(ben.getByLabel("Coupon preview")).not.toContainText("Boiled egg");
  });
});

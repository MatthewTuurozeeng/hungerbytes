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
  // Autofocus needs the window in front, which a test browser may not be: click
  // the PIN field as the cashier would, so typing goes there.
  await ben.getByLabel("Enter the student's order PIN").click();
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
    await expect(coupon.getByRole("row", { name: "Jollof rice 1 15.00" })).toBeVisible();
    await expect(coupon.getByRole("row", { name: "Total 30.00" })).toBeVisible();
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
    const esi = await orderAs("esi", ["banku", "fufu", "egg"]); // GH₵ 75.00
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

test.describe("F8 · payment method", () => {
  test.beforeEach(resetToday);

  test("enough on the Meal Plan: paid in full with it, and the coupon says so", async ({
    browser,
  }) => {
    const ama = await orderAs("ama", ["jollof"]);
    const ben = await counter(browser);
    await ben.keyboard.type(ama.pin);
    await ben.keyboard.press("Enter");
    const payment = ben.getByRole("region", { name: "Payment" });
    await expect(payment.getByRole("radio", { name: /Meal Plan/ })).toBeChecked();
    await ben.waitForTimeout(1000);
    await ben.keyboard.press("Enter");
    await expect(ben.getByLabel("Coupon preview")).toContainText(
      "Payment: Meal Plan (full amount)",
    );
  });

  test("short: top up by cash; the coupon says how much of each", async ({ browser }) => {
    const esi = await orderAs("esi", ["banku", "fufu", "egg"]); // GH₵ 75.00
    sql("UPDATE meal_plan_accounts SET balance_pesewas = 7000 WHERE user_id = 'u_esi'");
    const ben = await counter(browser);
    await ben.getByRole("button", { name: "PDF", exact: true }).click();
    await ben.keyboard.type(esi.pin);
    await ben.keyboard.press("Enter");
    await ben.getByRole("radio", { name: "Pay GH₵ 5.00 by cash" }).click();
    const download = ben.waitForEvent("download");
    await ben.waitForTimeout(1000);
    await ben.getByRole("button", { name: "Charge GH₵ 70.00 + GH₵ 5.00 by cash ↵" }).click();
    await expect(ben.getByText("+ GH₵ 5.00 top-up paid by cash")).toBeVisible();
    const coupon = ben.getByLabel("Coupon preview");
    for (const line of [
      "Payment: Meal Plan + Cash top-up",
      "Meal Plan: GH₵ 70.00",
      "Cash top-up: GH₵ 5.00",
    ]) {
      await expect(coupon.getByText(line, { exact: true })).toBeVisible();
    }
    let pdf = "";
    for await (const chunk of await (await download).createReadStream()) pdf += String(chunk);
    expect(pdf).toContain("(Payment: Meal Plan + Cash top-up) Tj");
    expect(pdf).toContain("(Meal Plan: GHS 70.00) Tj");
    expect(pdf).toContain("(Cash top-up: GHS 5.00) Tj");
  });

  test("M: the whole order by mobile money leaves the Meal Plan alone, short or not", async ({
    browser,
  }) => {
    const esi = await orderAs("esi", ["banku", "fufu", "egg"]); // GH₵ 75.00
    sql("UPDATE meal_plan_accounts SET balance_pesewas = 7000 WHERE user_id = 'u_esi'");
    const ben = await counter(browser);
    await ben.keyboard.type(esi.pin);
    await ben.keyboard.press("Enter");
    await expect(ben.getByText("Balance too low")).toBeVisible();
    await ben.keyboard.press("c");
    await expect(ben.getByRole("button", { name: /^Take GH₵ 75\.00 by cash/ })).toBeVisible();
    await ben.keyboard.press("p");
    await expect(ben.getByText("Balance too low")).toBeVisible();
    await ben.keyboard.press("m");
    await expect(ben.getByText("Balance too low")).toBeHidden();
    await ben.waitForTimeout(1000);
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("status")).toHaveText("Paid GH₵ 75.00 by mobile money");
    await expect(ben.getByText(/Meal Plan balance unchanged: GH₵ 70\.00/)).toBeVisible();
    const coupon = ben.getByLabel("Coupon preview");
    await expect(coupon).toContainText("Payment: MoMo (full amount)");
    await expect(coupon).not.toContainText("Walk-up");
    await expect(coupon).toContainText("Student ID");
    expect(sql(`SELECT payment_method AS p FROM orders WHERE id = '${esi.id}'`)).toEqual([
      { p: "momo" },
    ]);
    expect(
      sql("SELECT balance_pesewas AS b FROM meal_plan_accounts WHERE user_id = 'u_esi'"),
    ).toEqual([{ b: 7000 }]);
  });
});

test.describe("F8 · coupon as a PDF (demo), and the full amount at the counter", () => {
  test.beforeEach(resetToday);

  test("dish, drink, water, paper bag and takeaway container are all charged; the coupon downloads as a PDF, nothing is printed", async ({
    browser,
  }) => {
    // GH₵ 15 + 8 + 2 + 2 + 2 = GH₵ 29.00
    const ama = await orderAs("ama", ["jollof", "coke", "water_small", "paper_bag", "plate"]);
    const ben = await counter(browser);

    // Switch this counter to PDF; it is remembered across a reload.
    await ben.getByRole("button", { name: "PDF", exact: true }).click();
    await expect(ben.getByRole("button", { name: "PDF", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeFocused();
    await ben.reload();
    await ben.evaluate(() => {
      (window as unknown as { prints: number }).prints = 0;
      window.print = () => {
        (window as unknown as { prints: number }).prints++;
      };
    });
    await expect(ben.getByRole("button", { name: "PDF", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await ben.keyboard.type(ama.pin);
    await ben.keyboard.press("Enter");
    const items = ben.getByRole("region", { name: "Items" });
    for (const name of [
      "Jollof rice",
      "Coca-Cola",
      "Water 0.5 L",
      "Paper bag",
      "Takeaway container",
    ]) {
      await expect(items).toContainText(`${name} ×1`);
    }
    await expect(items).toContainText(/Total\s*GH₵ 29\.00/);
    const charge = ben.getByRole("button", { name: "Charge GH₵ 29.00 and print coupon ↵" });
    await expect(charge).toBeVisible();

    const download = ben.waitForEvent("download");
    await ben.waitForTimeout(1000);
    await ben.keyboard.press("Enter");
    await expect(ben.getByText("Meal Plan charged GH₵ 29.00")).toBeVisible();
    await expect(ben.getByText(/New balance: GH₵ 1\.00/)).toBeVisible();

    const file = await download;
    const ticket = sql<{ ticket: number }>(`SELECT ticket FROM orders WHERE id = '${ama.id}'`)[0]!
      .ticket;
    expect(file.suggestedFilename()).toBe(`coupon-${ticket}.pdf`);
    const stream = await file.createReadStream();
    let pdf = "";
    for await (const chunk of stream) pdf += String(chunk);
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("(HALLMARK COUPON)");
    for (const cell of ["Item", "Qty", "Paper bag", "Coca-Cola", "8.00", "Total", "29.00"]) {
      expect(pdf).toContain(`(${cell}) Tj`);
    }
    expect(pdf).toContain("(Amount \\(GHS\\)) Tj"); // no "₵" in the built-in PDF fonts
    // A small page, no wider than the receipt paper (80 mm = 227 pt).
    const [, w, h] = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf)!;
    expect(Number(w)).toBeLessThanOrEqual(227);
    expect(Number(h)).toBeLessThan(300);
    expect(pdf).toContain(`(Order ID ${ama.id}) Tj`);
    expect(pdf).toContain("(Student ID 51232026) Tj");
    await expect(ben.getByText(`Coupon saved as coupon-${ticket}.pdf.`)).toBeVisible();
    expect(await prints(ben)).toBe(0);

    // The Meal Plan was charged the whole order, takeout and drinks included.
    expect(
      sql<{ amount_pesewas: number }>(
        `SELECT amount_pesewas FROM meal_plan_charges WHERE order_id = '${ama.id}'`,
      ),
    ).toEqual([{ amount_pesewas: 2900 }]);
    await expect
      .poll(() =>
        sql<{ event: string }>(
          `SELECT event FROM timing_log WHERE order_id = '${ama.id}' ORDER BY id`,
        ).map((r) => r.event),
      )
      .toEqual(["pin_typed", "found", "charged", "printed"]);

    // F5 downloads it again, still without printing.
    const again = ben.waitForEvent("download");
    await ben.keyboard.press("F5");
    expect((await again).suggestedFilename()).toBe(`coupon-${ticket}.pdf`);
    expect(await prints(ben)).toBe(0);
  });
});

test.describe("F8 · counter edits an order at the desk", () => {
  test.beforeEach(resetToday);

  test("F4 adds a drink and a paper bag; Ama's phone shows them; the coupon has the order and student IDs", async ({
    browser,
  }) => {
    const amaPhone = await signedInPage(browser, "ama");
    await amaPhone.goto("/menu");
    await amaPhone
      .getByRole("listitem")
      .filter({ hasText: "Jollof rice" })
      .getByRole("button", { name: "Add" })
      .click();
    await amaPhone.getByRole("button", { name: /1 item · GH₵ 15\.00 · Review/ }).click();
    await amaPhone.getByRole("button", { name: "Confirm order" }).click();
    await expect(amaPhone).toHaveURL("/order");
    const { id, pin } = sql<{ id: string; pin: string }>(
      "SELECT id, pin FROM orders WHERE user_id = 'u_ama'",
    )[0]!;

    const ben = await counter(browser);
    await ben.keyboard.type(pin);
    await ben.keyboard.press("Enter");
    await expect(ben.getByRole("button", { name: /Charge GH₵ 15\.00/ })).toBeVisible();

    // F4 → edit: add a Coca-Cola and a paper bag, take nothing off.
    await ben.keyboard.press("F4");
    await expect(ben.getByRole("heading", { name: /Edit order #\d+/ })).toBeVisible();
    const dishes = ben.getByRole("region", { name: "Dishes" });
    await dishes.getByRole("button", { name: /Coca-Cola/ }).click();
    await dishes.getByRole("button", { name: /Paper bag/ }).click();
    const summary = ben.getByRole("complementary", { name: "Order" });
    await expect(summary).toContainText("Coca-Cola ×1 · new");
    await expect(summary).toContainText(/New total\s*GH₵ 25\.00/);
    await ben.keyboard.press("Enter");

    // Back on C2 with the new items and total; a quick Enter must not charge.
    const items = ben.getByRole("region", { name: "Items" });
    await expect(items).toContainText("Coca-Cola ×1");
    await expect(items).toContainText("Paper bag ×1");
    await expect(items).toContainText(/Total\s*GH₵ 25\.00/);
    expect(
      sql<{ total_pesewas: number }>(`SELECT total_pesewas FROM orders WHERE id = '${id}'`),
    ).toEqual([{ total_pesewas: 2500 }]);

    // Ama's phone shows the new items without a reload.
    await expect(amaPhone.getByText("Coca-Cola")).toBeVisible();
    await expect(amaPhone.getByText("Paper bag")).toBeVisible();

    // Esc on the edit screen changes nothing.
    await ben.keyboard.press("F4");
    await ben
      .getByRole("region", { name: "Dishes" })
      .getByRole("button", { name: /Malta/ })
      .click();
    await ben.keyboard.press("Escape");
    await expect(items).not.toContainText("Malta");

    await ben.waitForTimeout(1000);
    await ben.keyboard.press("Enter");
    await expect(ben.getByText("Meal Plan charged GH₵ 25.00")).toBeVisible();
    const coupon = ben.getByLabel("Coupon preview");
    await expect(coupon).toContainText(`Order ID ${id}`);
    await expect(coupon).toContainText("Student ID 51232026");
    await expect(coupon.getByRole("row", { name: "Paper bag 1 2.00" })).toBeVisible();
    await expect.poll(() => prints(ben)).toBe(1);
  });
});

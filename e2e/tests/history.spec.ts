import { expect, test } from "@playwright/test";
import { apiAs, resetToday, signedInPage } from "./helpers";

/** Order history: the student's own (S8, S9) and the counter's (C6), with how each was paid. */

async function as<T>(username: string, run: (api: Awaited<ReturnType<typeof apiAs>>) => T) {
  const api = await apiAs(username);
  try {
    return await run(api);
  } finally {
    await api.dispose();
  }
}

test.describe("Order history", () => {
  test.beforeEach(resetToday);

  test("a student sees past orders and opens one; the counter sees the day by payment method and reprints a coupon", async ({
    browser,
  }) => {
    // Kofi (GH₵ 15.00) orders jollof; at the desk the counter adds a coke (GH₵ 23.00 in
    // all) and takes the GH₵ 8.00 he is short by MoMo.
    const kofi = await as("kofi", async (api) => {
      const res = await api.post("/api/orders", {
        data: { items: [{ itemId: "jollof", qty: 1 }] },
      });
      expect(res.status()).toBe(201);
      return ((await res.json()) as { order: { id: string; ticket: number } }).order;
    });
    await as("ben", async (api) => {
      const edit = await api.put(`/api/counter/orders/${kofi.id}/items`, {
        data: {
          items: [
            { itemId: "jollof", qty: 1 },
            { itemId: "coke", qty: 1 },
          ],
        },
      });
      expect(edit.status()).toBe(200);
      const charge = await api.post(`/api/counter/orders/${kofi.id}/charge`, {
        data: { payDifference: "momo" },
      });
      expect(charge.status()).toBe(200);
      // A walk-up: 3 waters in cash.
      const walkup = await api.post("/api/counter/walkup", {
        data: { items: [{ itemId: "water_small", qty: 3 }], paymentMethod: "cash" },
      });
      expect(walkup.status()).toBe(201);
    });

    // S2 → S8: Kofi's order, paid, and how.
    const phone = await signedInPage(browser, "kofi");
    await phone.getByRole("link", { name: "Order history" }).click();
    await expect(phone).toHaveURL("/history");
    const list = phone.getByRole("list", { name: "Your orders" });
    const row = list.getByRole("link").first();
    await expect(row).toContainText(`Today`);
    await expect(row).toContainText(`#${kofi.ticket}`);
    await expect(row).toContainText("Paid");
    await expect(row).toContainText("Jollof rice, Coca-Cola");
    await expect(row).toContainText("Meal Plan + MoMo GH₵ 8.00");
    await expect(row).toContainText("GH₵ 23.00");

    // S9: the items and how the total was paid.
    await row.click();
    await expect(phone.getByRole("heading", { name: `Order #${kofi.ticket}` })).toBeVisible();
    await expect(phone.getByRole("region", { name: "Items" })).toContainText("Coca-Cola ×1");
    await expect(phone.getByRole("region", { name: "Payment" })).toContainText(
      "GH₵ 15.00 from your Meal Plan, GH₵ 8.00 by MoMo at the counter",
    );
    await phone.getByRole("link", { name: "Back" }).click();
    await expect(phone).toHaveURL("/history");

    // C1 → F6 → C6 on the counter desktop.
    const ben = await signedInPage(browser, "ben", {
      viewport: { width: 1100, height: 700 },
      isMobile: false,
      hasTouch: false,
    });
    await ben.evaluate(() => localStorage.setItem("hb_coupon_output", "pdf"));
    // Another window was in front: focus the page as the cashier would, by clicking.
    await ben.getByLabel("Enter the student's order PIN").click();
    await ben.keyboard.press("F6");
    await expect(ben.getByRole("heading", { name: /History/ })).toBeVisible();

    const totals = ben.getByRole("region", { name: "Totals" });
    await expect(totals).toContainText("2 · GH₵ 29.00");
    await expect(totals).toContainText(/Meal Plan · Today\s*GH₵ 15\.00/);
    await expect(totals).toContainText(/Cash · Today\s*GH₵ 6\.00/);
    await expect(totals).toContainText(/MoMo · Today\s*GH₵ 8\.00/);

    const table = ben.getByRole("region", { name: "Paid orders" });
    await expect(table.getByRole("row")).toHaveCount(3); // header + 2
    await expect(table).toContainText("Kofi Boateng");
    await expect(table).toContainText("Walk-up");
    await expect(table).toContainText("Served by");

    // Filter: Cash shows only the walk-up; MoMo only Kofi's difference.
    await ben.getByRole("button", { name: "Cash", exact: true }).click();
    await expect(table.getByRole("row")).toHaveCount(2);
    await expect(table).toContainText("3 × Water 0.5 L");
    await ben.getByRole("button", { name: "MoMo", exact: true }).click();
    await expect(table).toContainText("Kofi Boateng");
    await expect(table).not.toContainText("Walk-up");
    await ben.getByRole("button", { name: "All", exact: true }).click();

    // Search by name, pick it, and download its coupon again.
    await ben.getByLabel("Search").fill("kofi");
    await expect(table.getByRole("row")).toHaveCount(2);
    await table.getByRole("button", { name: `Order #${kofi.ticket}` }).click();
    const details = ben.getByRole("complementary", { name: "Order details" });
    await expect(details).toContainText("Meal Plan + MoMo GH₵ 8.00");
    await expect(details).toContainText("Ben");
    await expect(
      details.getByLabel("Coupon preview").getByRole("row", { name: /^Coca-Cola 1 8\.00$/ }),
    ).toBeVisible();
    const download = ben.waitForEvent("download");
    await details.getByRole("button", { name: "Download coupon again (F5)" }).click();
    expect((await download).suggestedFilename()).toBe(`coupon-${kofi.ticket}.pdf`);
    await expect(details).toContainText(
      `Coupon #${kofi.ticket} saved as coupon-${kofi.ticket}.pdf.`,
    );

    // Another day with nothing paid, then Esc back to the PIN.
    await ben.getByLabel("Day").fill("2020-01-01");
    await expect(table).toContainText("No orders paid on");
    await ben.keyboard.press("Escape");
    await expect(ben.getByLabel("Enter the student's order PIN")).toBeVisible();
  });

  test("a student with no orders is told so", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/history");
    await expect(ama.getByText("No orders yet. Your orders will show here.")).toBeVisible();
  });
});

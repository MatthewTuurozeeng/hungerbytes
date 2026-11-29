import { expect, test } from "@playwright/test";
import { apiAs, resetToday, signedInPage, sql } from "./helpers";

/** GH₵ 110.00 a day: the phone shows it going down as it is spent, and full again the next day. */
test.describe("Daily Meal Plan", () => {
  test.beforeEach(resetToday);
  test.afterAll(resetToday);

  test("a plan emptied yesterday is full today, and drops on the phone as soon as it is charged", async ({
    browser,
  }) => {
    sql(
      "UPDATE meal_plan_accounts SET balance_pesewas = 0, balance_date = '2026-01-01' WHERE user_id = 'u_ama'",
    );
    const phone = await signedInPage(browser, "ama");
    const balance = phone.getByRole("region", { name: "Meal Plan balance" });
    await expect(balance).toContainText("GH₵ 110.00");

    const ama = await apiAs("ama");
    const res = await ama.post("/api/orders", { data: { items: [{ itemId: "jollof", qty: 1 }] } });
    const { order } = (await res.json()) as { order: { id: string } };
    await ama.dispose();
    const ben = await apiAs("ben");
    expect((await ben.post(`/api/counter/orders/${order.id}/charge`, { data: {} })).status()).toBe(
      200,
    );
    await ben.dispose();
    // No reload.
    await expect(balance).toContainText("GH₵ 95.00");
  });
});

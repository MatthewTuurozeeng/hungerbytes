import { expect, test } from "@playwright/test";
import { apiAs, reloadHallmark, resetToday, signedInPage, sql } from "./helpers";

type Order = { id: string; pin: string; status: string; ahead: number };

async function orderAs(username: string, itemIds: string[]): Promise<Order> {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  expect(res.status()).toBe(201);
  const { order } = (await res.json()) as { order: Order };
  await api.dispose();
  return order;
}

const jollofLeft = () =>
  sql<{ n: number }>(
    "SELECT portions_left AS n FROM daily_stock WHERE item_id = 'jollof' ORDER BY date DESC LIMIT 1",
  )[0]!.n;

test.describe("F11 · expiry", () => {
  test.beforeEach(resetToday);

  test("a no-show's order expires: portions back on K1, the next student called, C5 says when", async ({
    browser,
  }) => {
    // Holds shortened to 9 seconds after the call, and "come now" only at the
    // front: Ama is called at once, Kofi waits behind her.
    sql(`UPDATE settings SET value = CASE key
           WHEN 'queueTriggerMinutes' THEN '0' WHEN 'callAtPeopleLeft' THEN '0'
           WHEN 'holdAfterCallMinutes' THEN '0.15' ELSE value END`);
    await reloadHallmark();

    const akos = await signedInPage(browser, "akos");
    const jollof = akos.getByRole("listitem").filter({ hasText: "Jollof rice" });
    const start = jollofLeft();
    await expect(jollof).toContainText(`${start} left`);

    const amaOrder = await orderAs("ama", ["jollof"]);
    expect(amaOrder).toMatchObject({ status: "CALLED", ahead: 0 });
    await expect(jollof).toContainText(`${start - 1} left`);

    const ama = await signedInPage(browser, "ama");
    const kofi = await signedInPage(browser, "kofi");
    expect(await orderAs("kofi", ["egg"])).toMatchObject({ status: "WAITING", ahead: 1 });
    await kofi.goto("/order");

    // Ama never comes. Her hold runs out: the food goes back and Kofi is called.
    const banner = kofi.getByRole("alertdialog", { name: "It's your turn" });
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await expect(jollof).toContainText(`${start} left`);
    expect(jollofLeft()).toBe(start);

    // Ama's phone says so, and nothing was charged.
    await expect(ama.getByRole("status")).toContainText(
      /Your order expired at \d\d:\d\d\. Nothing was charged\./,
    );
    const [row] = sql<{ status: string; expired_at: string }>(
      `SELECT status, expired_at FROM orders WHERE id = '${amaOrder.id}'`,
    );
    expect(row!.status).toBe("EXPIRED");
    expect(sql(`SELECT * FROM meal_plan_charges WHERE order_id = '${amaOrder.id}'`)).toEqual([]);

    // Opening the app later still says it.
    await ama.reload();
    await expect(ama.getByRole("status")).toContainText("Your order expired at");

    // Ama turns up late: the counter shows when it expired (C5).
    const ben = await signedInPage(browser, "ben");
    await ben.getByLabel("Enter the student's order PIN").fill(amaOrder.pin);
    await ben.keyboard.press("Enter");
    const time = new Date(row!.expired_at).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Africa/Accra",
    });
    await expect(ben.getByRole("alert")).toContainText(`Order expired at ${time}`);
  });
});

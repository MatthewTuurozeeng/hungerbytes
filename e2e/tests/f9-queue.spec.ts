import { expect, test } from "@playwright/test";
import { addQueueFillers, apiAs, reloadHallmark, resetToday, signedInPage, sql } from "./helpers";

test.describe("F9 · virtual queue", () => {
  test.beforeEach(resetToday);

  test("S7 counts down without refresh; Ama is called once, at 3 ahead", async ({ browser }) => {
    const fillers = addQueueFillers(6);
    sql("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'");
    await reloadHallmark();

    // Ama orders behind 6 others: virtual queue.
    const amaApi = await apiAs("ama");
    const res = await amaApi.post("/api/orders", { data: { itemIds: ["jollof"] } });
    const { order } = (await res.json()) as {
      order: { id: string; status: string; ahead: number };
    };
    await amaApi.dispose();
    expect(order).toMatchObject({ status: "WAITING", ahead: 6 });

    const ama = await signedInPage(browser, "ama");
    await ama.goto("/order");
    await ama.getByRole("button", { name: /^6 people ahead/ }).click();
    await expect(ama).toHaveURL("/queue");
    const place = ama.getByRole("region", { name: "Your place" });
    await expect(place).toContainText("6");
    await expect(ama.getByText("We'll alert you when 3 people are left.")).toBeVisible();
    await expect(ama.getByText(/Food held until \d\d:\d\d \(\d+ min\)/)).toBeVisible();

    const ben = await apiAs("ben");
    const charge = async (id: string) =>
      expect((await ben.post(`/api/counter/orders/${id}/charge`, { data: {} })).status()).toBe(200);

    await charge(fillers[0]!);
    await expect(place).toContainText("5");
    await charge(fillers[1]!);
    await expect(place).toContainText("4");
    expect(sql(`SELECT status FROM orders WHERE id = '${order.id}'`)[0]).toEqual({
      status: "WAITING",
    });

    // At 3 ahead: called.
    await charge(fillers[2]!);
    await expect(place).toContainText("It's your turn");
    // On S7 itself (the full-screen alert says it too).
    await expect(
      ama.getByRole("main").getByText(/Come within \d+ min: food held until \d\d:\d\d/),
    ).toBeVisible();
    await expect(ama.getByRole("alertdialog", { name: "It's your turn" })).toBeVisible();
    const calledAt = sql<{ called_at: string }>(
      `SELECT called_at FROM orders WHERE id = '${order.id}'`,
    )[0]!.called_at;
    expect(calledAt).toBeTruthy();

    // More charges don't call her again.
    await charge(fillers[3]!);
    await charge(fillers[4]!);
    await ama.waitForTimeout(300);
    expect(
      sql<{ called_at: string; status: string }>(
        `SELECT called_at, status FROM orders WHERE id = '${order.id}'`,
      )[0],
    ).toEqual({ called_at: calledAt, status: "CALLED" });
    await ben.dispose();
  });

  test("S2 shows the live wait for students who have not ordered", async ({ browser }) => {
    const fillers = addQueueFillers(6);
    await reloadHallmark();
    // Ben's counter screen is on: the counter is open (F14).
    await signedInPage(browser, "ben");
    const kofi = await signedInPage(browser, "kofi");
    const counter = kofi.getByRole("region", { name: "Counter" });
    await expect(counter).toContainText("about 3 min"); // 6 × 30 s

    const ben = await apiAs("ben");
    for (const id of fillers.slice(0, 2)) {
      await ben.post(`/api/counter/orders/${id}/charge`, { data: {} });
    }
    await ben.dispose();
    await expect(counter).toContainText("about 2 min"); // 4 × 30 s, no reload
  });
});

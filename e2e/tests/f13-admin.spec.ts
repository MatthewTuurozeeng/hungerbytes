import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { addQueueFillers, apiAs, reloadHallmark, resetToday, signedInPage, sql } from "./helpers";

// A1 is a desktop or tablet screen.
test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

async function orderAs(username: string, itemIds: string[]) {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  const { order } = (await res.json()) as { order: { ahead: number; status: string } };
  await api.dispose();
  return order;
}

async function adminPage(browser: Browser): Promise<Page> {
  const admin = await signedInPage(browser, "admin");
  await expect(admin.getByRole("heading", { name: "Queue and expiry" })).toBeVisible();
  return admin;
}

test.describe("F13 · admin settings and timing export", () => {
  test.beforeEach(resetToday);

  test('changing "come now" from 3 to 5 people left calls the students at 4 and 5 ahead at once', async ({
    browser,
  }) => {
    addQueueFillers(4);
    sql("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'");
    await reloadHallmark();
    expect(await orderAs("ama", ["jollof"])).toMatchObject({ status: "WAITING", ahead: 4 });
    expect(await orderAs("kofi", ["egg"])).toMatchObject({ status: "WAITING", ahead: 5 });
    expect(await orderAs("esi", ["egg"])).toMatchObject({ status: "WAITING", ahead: 6 });

    const phones = await Promise.all(
      ["ama", "kofi", "esi"].map(async (u) => {
        const p = await signedInPage(browser, u);
        await p.goto("/order");
        await expect(p.getByText(/people ahead/)).toBeVisible();
        return p;
      }),
    );
    const [ama, kofi, esi] = phones as [Page, Page, Page];
    const turn = (p: Page) => p.getByRole("alertdialog", { name: "It's your turn" });

    const admin = await adminPage(browser);
    const comeNow = admin.getByLabel('Send "come now" at, people left');
    await expect(comeNow).toHaveValue("3");
    const save = admin.getByRole("button", { name: "Save settings" });
    await expect(save).toBeDisabled();
    await comeNow.fill("5");
    await save.click();
    await expect(admin.getByRole("status")).toHaveText("Saved. The new settings are in force now.");

    // No refresh: Ama (4 ahead) and Kofi (5 ahead) are called; Esi (6 ahead) still waits.
    await expect(turn(ama)).toBeVisible();
    await expect(turn(kofi)).toBeVisible();
    await expect(esi.getByText(/6 people ahead/)).toBeVisible();
    await expect(turn(esi)).toBeHidden();
    expect(sql("SELECT value FROM settings WHERE key = 'callAtPeopleLeft'")).toEqual([
      { value: "5" },
    ]);

    // A number out of range is refused with what's allowed.
    await comeNow.fill("0");
    await save.click();
    await expect(admin.getByRole("alert")).toHaveText('"Come now" must be 1 to 50 people.');
  });

  test("menu: change a price, turn a dish off and on, add a dish with its photo; students see it live", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    const malta = ama.getByRole("listitem").filter({ hasText: "Malta Guinness" });
    await expect(malta).toContainText("GH₵ 10.00");

    const admin = await adminPage(browser);
    const row = admin.getByRole("listitem", { name: "Malta Guinness" });
    await row.getByLabel("Price of Malta Guinness, GH₵").fill("9.50");
    await row.getByLabel("Starting portions of Malta Guinness").fill("24");
    await row.getByRole("button", { name: "Save Malta Guinness" }).click();
    await expect(admin.getByRole("status")).toHaveText("Malta Guinness saved.");
    await expect(malta).toContainText("GH₵ 9.50");
    expect(
      sql("SELECT price_pesewas AS p, starting_portions AS n FROM menu_items WHERE id = 'malta'"),
    ).toEqual([{ p: 950, n: 24 }]);

    const on = row.getByRole("switch", { name: "Malta Guinness on the menu" });
    await expect(on).toHaveAttribute("aria-checked", "true");
    await on.click();
    await expect(on).toHaveAttribute("aria-checked", "false");
    await expect(row).toContainText("Off");
    await expect(malta).toHaveCount(0);
    await on.click();
    await expect(admin.getByRole("status")).toHaveText("Malta Guinness is back on the menu.");
    await expect(malta).toContainText("GH₵ 9.50");

    // Adding: the same form as the kitchen's, photo required.
    await admin.getByRole("button", { name: "+ Add a dish" }).click();
    const form = admin.getByRole("form", { name: "Add a dish" });
    await form.getByLabel("Name").fill("Test waakye");
    await form.getByLabel("Price (GH₵)").fill("18");
    await form.getByLabel("Photo of the dish").setInputFiles({
      name: "waakye.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
    await form.getByRole("button", { name: "Add to today's menu" }).click();
    await expect(admin.getByRole("status")).toHaveText("Test waakye is on the menu.");
    await expect(admin.getByRole("listitem", { name: "Test waakye" })).toBeVisible();
    await expect(ama.getByRole("listitem").filter({ hasText: "Test waakye" })).toContainText(
      "GH₵ 18.00",
    );
  });

  test("export the timing log for a day as CSV", async ({ browser }) => {
    const ben = await apiAs("ben");
    const res = await ben.post("/api/counter/walkup", {
      data: { items: [{ itemId: "coke", qty: 1 }], paymentMethod: "cash" },
    });
    const { receipt } = (await res.json()) as { receipt: { orderId: string; ticket: number } };
    await ben.post(`/api/counter/orders/${receipt.orderId}/printed`);
    await ben.dispose();

    const admin = await adminPage(browser);
    const day = admin.getByLabel("Day");
    const today = new Date().toISOString().slice(0, 10);
    await expect(day).toHaveValue(today);
    const download = admin.waitForEvent("download");
    await admin.getByRole("link", { name: "Export timing log (CSV)" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`hungerbytes-timing-${today}.csv`);
    const lines = (await readFile((await file.path())!, "utf8")).trim().split("\r\n");
    expect(lines[0]).toBe(
      "order,ticket,status,payment,confirmed,called,pin typed,found,charged,printed,seconds at counter",
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(new RegExp(`^${receipt.orderId},${receipt.ticket},PAID,cash,`));
  });
});

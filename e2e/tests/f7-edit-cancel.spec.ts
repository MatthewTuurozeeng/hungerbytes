import { expect, test, type Page } from "@playwright/test";
import { apiAs, resetToday, signedInPage } from "./helpers";

type Order = { pin: string; ticket: number; ahead: number; items: { itemId: string }[] };

const dish = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

/** Portions left on K1. */
async function k1(id: string) {
  const kitchen = await apiAs("akos");
  const { items } = (await (await kitchen.get("/api/kitchen/stock")).json()) as {
    items: { id: string; left: number }[];
  };
  await kitchen.dispose();
  return items.find((i) => i.id === id)!.left;
}

async function orderAs(username: string, itemIds: string[]): Promise<Order> {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  expect(res.status()).toBe(201);
  const { order } = (await res.json()) as { order: Order };
  await api.dispose();
  return order;
}

async function currentOrder(username: string): Promise<Order> {
  const api = await apiAs(username);
  const { order } = (await (await api.get("/api/orders/current")).json()) as { order: Order };
  await api.dispose();
  return order;
}

test.describe("F7 · edit and cancel", () => {
  test.beforeEach(resetToday);

  test("Ama swaps chicken for fish: PIN, ticket and place unchanged; K1 chicken +1, fish −1", async ({
    browser,
  }) => {
    await orderAs("kofi", ["egg"]); // someone ahead of Ama
    const before = await orderAs("ama", ["chicken", "egg"]);
    expect(await k1("chicken")).toBe(29);
    expect(await k1("fish")).toBe(30);

    const ama = await signedInPage(browser, "ama");
    await ama.goto("/order");
    await ama.getByRole("button", { name: "Edit order" }).click();
    await expect(ama).toHaveURL("/order/edit");
    await expect(
      ama.getByText(`PIN ${before.pin.slice(0, 3)} ${before.pin.slice(3)}`),
    ).toBeVisible();

    // Same labels as S3 (fix 6); removed shows "Removed · Undo".
    await dish(ama, "Fried chicken").getByRole("button", { name: "Added ✓" }).click();
    await expect(dish(ama, "Fried chicken")).toContainText("Removed ·");
    await ama.getByRole("button", { name: "Undo removing Fried chicken" }).click();
    await expect(dish(ama, "Fried chicken").getByRole("button", { name: "Added ✓" })).toBeVisible();
    await dish(ama, "Fried chicken").getByRole("button", { name: "Added ✓" }).click();

    await dish(ama, "Fried fish").getByRole("button", { name: "Add" }).click();
    await expect(dish(ama, "Fried fish").getByRole("button", { name: "Added ✓" })).toBeVisible();
    const totals = ama.getByRole("region", { name: "New total" });
    await expect(totals).toContainText("GH₵ 25.00");
    await expect(totals).toContainText("GH₵ 5.00");

    await ama.getByRole("button", { name: "Save changes" }).click();
    await expect(ama).toHaveURL("/order");
    await expect(ama.getByRole("region", { name: "Items" })).toContainText("Fried fish");
    await expect(ama.getByRole("region", { name: "Items" })).not.toContainText("Fried chicken");

    const after = await currentOrder("ama");
    expect(after.pin).toBe(before.pin);
    expect(after.ticket).toBe(before.ticket);
    expect(after.ahead).toBe(before.ahead);
    expect(await k1("chicken")).toBe(30);
    expect(await k1("fish")).toBe(29);
  });

  test("cancel: Keep my order closes the sheet; Yes cancels and the food goes back", async ({
    browser,
  }) => {
    await orderAs("esi", ["jollof", "banku"]);
    expect(await k1("banku")).toBe(29);

    const esi = await signedInPage(browser, "esi");
    await esi.goto("/order");
    await esi.getByRole("button", { name: "Cancel order" }).click();
    const sheet = esi.getByRole("dialog", { name: "Cancel this order?" });
    await expect(sheet).toContainText("Nothing has been charged");
    await expect(sheet.getByRole("button", { name: "Keep my order" })).toBeFocused();
    await sheet.getByRole("button", { name: "Keep my order" }).click();
    await expect(sheet).toBeHidden();
    expect(await k1("banku")).toBe(29);

    await esi.getByRole("button", { name: "Cancel order" }).click();
    await sheet.getByRole("button", { name: "Yes, cancel order" }).click();
    await expect(esi).toHaveURL("/");
    await expect(esi.getByText("Order cancelled. Nothing was charged.")).toBeVisible();
    await expect(esi.getByRole("button", { name: "See today's menu" })).toBeVisible();
    expect(await k1("banku")).toBe(30);
    expect(await k1("jollof")).toBe(30);
  });

  test("a cancel in another tab closes S5 here too", async ({ browser }) => {
    await orderAs("kofi", ["egg"]);
    const kofi = await signedInPage(browser, "kofi");
    await kofi.goto("/order");
    await expect(kofi.getByRole("heading", { name: "Order confirmed" })).toBeVisible();

    const otherTab = await apiAs("kofi");
    expect((await otherTab.delete("/api/orders/current")).status()).toBe(200);
    await otherTab.dispose();
    await expect(kofi).toHaveURL("/");
  });
});

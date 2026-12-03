import { expect, test, type Page } from "@playwright/test";
import { apiAs, resetToday, signedInPage } from "./helpers";

/** × closes screens, sheets and messages, and says what closing does. */

async function orderAs(username: string, itemIds: string[]) {
  const api = await apiAs(username);
  const res = await api.post("/api/orders", { data: { itemIds } });
  expect(res.status()).toBe(201);
  const { order } = (await res.json()) as { order: { id: string; pin: string; ticket: number } };
  await api.dispose();
  return order;
}

test.describe("Close buttons", () => {
  test.beforeEach(resetToday);

  test("student: close the order screen, the cancel sheet and the notice", async ({ browser }) => {
    await orderAs("ama", ["jollof"]);
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/order");
    await expect(ama.getByRole("heading", { name: "Order confirmed" })).toBeVisible();

    // × goes home; the order stays and is one tap away.
    await ama.getByRole("button", { name: "Close, back to home. Your order stays." }).click();
    await expect(ama).toHaveURL("/");
    await ama.getByRole("button", { name: /View my order/ }).click();
    await expect(ama).toHaveURL("/order");

    // The cancel sheet: × keeps the order.
    await ama.getByRole("button", { name: "Cancel order" }).click();
    const sheet = ama.getByRole("dialog", { name: "Cancel this order?" });
    await sheet.getByRole("button", { name: "Close, keep my order" }).click();
    await expect(sheet).toBeHidden();
    await expect(ama.getByRole("heading", { name: "Order confirmed" })).toBeVisible();

    // Cancel it after all: home says so, and × puts the notice away.
    await ama.getByRole("button", { name: "Cancel order" }).click();
    await sheet.getByRole("button", { name: "Yes, cancel order" }).click();
    const notice = ama.getByRole("status").filter({ hasText: "Order cancelled" });
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "Dismiss message" }).click();
    await expect(notice).toBeHidden();
  });

  test("counter: close the paid screen, a message and the order details", async ({ browser }) => {
    const ama = await orderAs("ama", ["jollof"]);
    const ben = await signedInPage(browser, "ben", {
      viewport: { width: 1100, height: 700 },
      isMobile: false,
      hasTouch: false,
    });
    await ben.evaluate(() => localStorage.setItem("hb_coupon_output", "pdf"));
    const pin = ben.getByLabel("Enter the student's order PIN");
    await pin.click();

    // A message on C1: Esc or × puts it away, and the PIN field is ready again.
    await ben.keyboard.type("99999");
    await ben.keyboard.press("Enter");
    const message = ben.getByRole("alert").filter({ hasText: "No active order" });
    await expect(message).toBeVisible();
    await ben.keyboard.press("Escape");
    await expect(message).toBeHidden();
    await expect(pin).toBeFocused();
    await ben.keyboard.press("Enter");
    await message.getByRole("button", { name: "Dismiss message (Esc)" }).click();
    await expect(message).toBeHidden();

    // C3: × is the same as Next order.
    await pin.fill("");
    await ben.keyboard.type(ama.pin);
    await ben.keyboard.press("Enter");
    const download = ben.waitForEvent("download");
    await ben.getByRole("button", { name: /Charge GH₵ 15\.00 and print coupon/ }).click();
    await download;
    await expect(ben.getByRole("heading", { name: `Order #${ama.ticket}` })).toBeVisible();
    await ben.getByRole("button", { name: "Close, next order (Enter)" }).click();
    await expect(pin).toBeVisible();

    // C6: × closes the order's details.
    await pin.click();
    await ben.keyboard.press("F6");
    await ben.getByRole("button", { name: `Order #${ama.ticket}` }).click();
    const details = ben.getByRole("complementary", { name: "Order details" });
    await expect(details.getByRole("heading", { name: `Order #${ama.ticket}` })).toBeVisible();
    await details.getByRole("button", { name: "Close order details" }).click();
    await expect(details).toContainText("Pick an order");
  });

  test("kitchen: the Undo bar can be put away", async ({ browser }) => {
    const akos: Page = await signedInPage(browser, "akos", {
      viewport: { width: 1024, height: 768 },
      isMobile: false,
    });
    await akos.getByRole("button", { name: "Add a pan of 20 to Jollof rice" }).click();
    const bar = akos
      .getByRole("status")
      .filter({ has: akos.getByRole("button", { name: /^Undo:/ }) });
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: "Dismiss" }).click();
    await expect(bar).toBeHidden();
  });
});

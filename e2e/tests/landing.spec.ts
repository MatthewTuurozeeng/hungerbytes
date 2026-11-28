import { expect, test } from "@playwright/test";
import { BASE } from "./helpers";

test.describe("Landing page", () => {
  test("signed out, / shows the landing page and leads to log in", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/HungerBytes/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Lunch at Hallmark, without the line." }),
    ).toBeVisible();
    for (const name of ["How it works", "For Meal Plan students", "For Hallmark staff"]) {
      await expect(page.getByText(name, { exact: true }).first()).toBeAttached();
    }

    // The FAQ opens and closes with the keyboard or a tap.
    const q = page.getByText("Do I pay in the app?");
    await q.click();
    await expect(page.getByText(/Nothing is charged online/)).toBeVisible();

    // Nothing spills sideways on a phone.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByRole("link", { name: "Log in to order" }).first().click();
    await expect(page).toHaveURL("/login");
    await page.getByRole("link", { name: "← HungerBytes" }).click();
    await expect(page).toHaveURL("/");
  });

  test("on a phone, the menu button opens the section links; a link jumps there and closes it", async ({
    page,
  }) => {
    await page.goto("/");
    const open = page.getByRole("button", { name: "Open menu" });
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await open.click();
    const menu = page.locator("#site-menu");
    await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await menu.getByRole("link", { name: "FAQ" }).click();
    await expect(menu).toHaveCount(0);
    await expect(page).toHaveURL(/#faq$/);
    // The heading lands clear of the sticky header.
    const top = await page.getByRole("heading", { name: "Good to know." }).first().boundingBox();
    expect(top!.y).toBeGreaterThanOrEqual(64);

    // Escape closes it too.
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });

  test("on a desktop, the links sit centred and follow the section in view", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`${BASE}/`);
    const nav = page.getByRole("navigation", { name: "Main" });
    const box = (await nav.boundingBox())!;
    // Centred on the page, whatever the logo and button widths.
    expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThanOrEqual(2);
    // Logo, links and Log in share one line.
    const mid = async (name: string, role: "link" = "link") => {
      const b = (await page.getByRole(role, { name, exact: true }).first().boundingBox())!;
      return b.y + b.height / 2;
    };
    const line = await mid("Students");
    expect(Math.abs((await mid("Log in")) - line)).toBeLessThanOrEqual(1);
    expect(Math.abs((await mid("HungerBytes")) - line)).toBeLessThanOrEqual(1);

    await expect(nav.locator("[aria-current]")).toHaveCount(0);
    await nav.getByRole("link", { name: "Staff" }).click();
    await expect(nav.getByRole("link", { name: "Staff" })).toHaveAttribute(
      "aria-current",
      "location",
    );
    await page.getByRole("heading", { name: "Good to know." }).first().scrollIntoViewIfNeeded();
    await expect(nav.getByRole("link", { name: "FAQ" })).toHaveAttribute(
      "aria-current",
      "location",
    );
    await context.close();
  });

  test("signed in, a student at / sees S2, not the landing page", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Student ID or username").fill("ama");
    await page.getByLabel("Password").fill("demo1234");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: /Hi, Ama/ })).toBeVisible();
    await expect(page.getByText("Lunch at Hallmark, without the line.")).toBeHidden();
  });

  test("deep links still ask to log in", async ({ page }) => {
    await page.goto("/menu");
    await expect(page).toHaveURL("/login");
  });
});

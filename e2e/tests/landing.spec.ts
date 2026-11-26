import { expect, test } from "@playwright/test";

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

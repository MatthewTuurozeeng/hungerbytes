import { expect, test } from "@playwright/test";
import { resetToday, sql } from "./helpers";

/** S1: who to ask for a new password, there when it is needed and out of the way when not. */
test.describe("Forgot password", () => {
  const unlock = () => sql("DELETE FROM login_attempts");
  test.beforeEach(resetToday);
  test.afterEach(unlock);

  test("opens on a tap with an email already started, and closes again", async ({ page }) => {
    await page.goto("/login");
    const help = page.getByRole("region", { name: "Log-in help" });
    const toggle = page.getByRole("button", { name: "Forgot your password?" });
    await expect(help).toBeHidden();
    await toggle.click();
    await expect(help).toContainText("ID card");
    const link = new URL((await help.getByRole("link").getAttribute("href"))!);
    expect(link.protocol + link.pathname).toBe("mailto:hungerbytes.help@gmail.com");
    expect(link.searchParams.get("subject")).toBe("HungerBytes: new password");
    expect(link.searchParams.get("body")).toContain("Student ID:");
    await toggle.click();
    await expect(help).toBeHidden();
  });

  test("opens by itself when locked out, not on one wrong password", async ({ page }) => {
    await page.goto("/login");
    const help = page.getByRole("region", { name: "Log-in help" });
    const wrong = async () => {
      await page.getByLabel("Student ID or username").fill("nobody.here");
      await page.getByLabel("Password", { exact: true }).fill("wrong-password");
      await page.getByRole("button", { name: "Log in" }).click();
      await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
    };
    await wrong();
    await expect(page.getByRole("alert")).toContainText("not right");
    await expect(help).toBeHidden();
    for (let i = 0; i < 4; i++) await wrong();
    await expect(page.getByRole("alert")).toContainText("Too many tries");
    await expect(help).toBeVisible();
  });
});

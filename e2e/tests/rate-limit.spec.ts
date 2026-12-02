import { expect, test } from "@playwright/test";
import { signedInPage } from "./helpers";

/**
 * When the server's rate limit answers 429, people are told what happened and
 * how long to wait, not "check your connection". The e2e server runs with the
 * limits off (it logs in far faster than people do), so the 429 is faked here;
 * server/test/rate-limit.test.ts checks the limits themselves.
 */
const tooMany = { error: "too_many_requests", retryAfterSec: 60 };

test("a login refused by the rate limit says to wait a minute", async ({ page }) => {
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({ status: 429, json: tooMany, headers: { "Retry-After": "60" } }),
  );
  await page.goto("/login");
  await page.getByLabel("Student ID or username").fill("ama");
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Log in" }).click();

  await expect(page.getByText("Too many logins from this network just now.")).toBeVisible();
  const banner = page.getByRole("alert").filter({ hasText: "Too many requests in a short time" });
  await expect(banner).toContainText(/Wait (60|59) s, then try again/);
});

test("a student over the limit sees the wait, counting down, and it goes away", async ({
  browser,
}) => {
  const ama = await signedInPage(browser, "ama");
  // The home screen reads the balance through the app's own api(): refuse it once.
  let refused = false;
  await ama.route("**/api/me/balance", (route) => {
    if (refused) return route.fallback();
    refused = true;
    return route.fulfill({ status: 429, json: { ...tooMany, retryAfterSec: 2 } });
  });
  await ama.reload();
  const banner = ama.getByRole("alert").filter({ hasText: "Too many requests in a short time" });
  await expect(banner).toContainText("Nothing you entered was lost.");
  await expect(banner).toBeHidden({ timeout: 4000 });
});

import { expect, test, type Page } from "@playwright/test";

async function logIn(page: Page, username: string, password = "demo1234") {
  await page.goto("/login");
  await page.getByLabel("Student ID or username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

test.describe("F3 · login and role-based access", () => {
  for (const [username, path, heading] of [
    ["ama", "/", /Hi, Ama/],
    ["ben", "/counter", /Counter/],
    ["akos", "/kitchen", /Kitchen/],
    ["admin", "/admin", /Admin/],
  ] as const) {
    test(`${username} lands on ${path}`, async ({ page }) => {
      await logIn(page, username);
      await expect(page).toHaveURL(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    });
  }

  test("a student can log in with their student ID", async ({ page }) => {
    await logIn(page, "51232026");
    await expect(page.getByRole("heading", { name: /Hi, Ama/ })).toBeVisible();
  });

  test("signed out, any page sends you to log in", async ({ page }) => {
    await page.goto("/counter");
    await expect(page).toHaveURL("/login");
  });

  test("logged in as ama, visiting /counter redirects to /", async ({ page }) => {
    await logIn(page, "ama");
    await expect(page).toHaveURL("/");
    await page.goto("/counter");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: /Hi, Ama/ })).toBeVisible();
  });

  test("POST /api/counter/orders/x/charge with Ama's cookie returns 403", async ({ page }) => {
    await logIn(page, "ama");
    await expect(page).toHaveURL("/");
    const res = await page.request.post("/api/counter/orders/x/charge");
    expect(res.status()).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
  });

  test("a wrong password shows a friendly error", async ({ page }) => {
    await logIn(page, "kofi", "wrong-password");
    await expect(page.getByRole("alert")).toHaveText(/ID or password is not right/);
    await expect(page).toHaveURL("/login");
  });

  test("staff can log out", async ({ page }) => {
    await logIn(page, "ben");
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL("/login");
    await page.goto("/counter");
    await expect(page).toHaveURL("/login");
  });

  test("the session survives a reload", async ({ page }) => {
    await logIn(page, "esi");
    await expect(page.getByRole("heading", { name: /Hi, Esi/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: /Hi, Esi/ })).toBeVisible();
  });
});

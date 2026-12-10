import { expect, test, type Browser } from "@playwright/test";
import { execSync } from "node:child_process";
import { resetToday } from "./helpers";

/**
 * Security review, in the built app as Cloudflare serves it (the tests' wrangler on 8788
 * serves client/dist with its _headers file): every page has the security
 * headers, and the Content-Security-Policy breaks nothing.
 */
const PROD = "http://localhost:8788";
const root = new URL("../..", import.meta.url).pathname;

test.beforeAll(() => {
  execSync("npm run build -w client", { cwd: root, stdio: "ignore" });
});
test.beforeEach(resetToday);

async function signIn(browser: Browser, username: string) {
  const context = await browser.newContext({
    baseURL: PROD,
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const blocked: string[] = [];
  page.on("console", (m) => {
    if (/Content.Security.Policy|Refused to/i.test(m.text())) blocked.push(m.text());
  });
  await page.goto("/login");
  await page.getByLabel("Student ID or username").fill(username);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login$/);
  return { page, blocked };
}

test("pages carry the security headers", async ({ request }) => {
  for (const path of ["/", "/login", "/counter", "/admin"]) {
    const res = await request.get(`${PROD}${path}`);
    const h = res.headers();
    expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"], path).toContain("script-src 'self'");
    expect(h["x-frame-options"], path).toBe("DENY");
    expect(h["x-content-type-options"], path).toBe("nosniff");
  }
  const sw = await request.get(`${PROD}/sw.js`);
  expect(sw.headers()["cache-control"]).toBe("no-cache");
});

test("the Content-Security-Policy blocks nothing the app uses", async ({ browser }) => {
  const ama = await signIn(browser, "ama");
  await expect(ama.page.getByText("Meal Plan balance")).toBeVisible();
  await ama.page.goto("/menu");
  await ama.page
    .getByRole("listitem")
    .filter({ hasText: "Jollof rice" })
    .getByRole("button", { name: "Add" })
    .click();
  await ama.page.getByRole("button", { name: /Review/ }).click();
  await ama.page.getByRole("button", { name: "Confirm order" }).click();
  await expect(ama.page.getByRole("region", { name: "Your order PIN" })).toBeVisible();

  const ben = await signIn(browser, "ben");
  await expect(ben.page.getByLabel("Enter the student's order PIN")).toBeFocused();
  await ben.page.keyboard.press("F2");
  await expect(ben.page.getByRole("heading", { name: "Walk-up order" })).toBeVisible();

  const akos = await signIn(browser, "akos");
  await expect(akos.page.getByRole("heading", { name: "Food" })).toBeVisible();
  await akos.page.getByRole("button", { name: "+ Add a dish" }).click();
  await akos.page.getByLabel("Photo of the dish").setInputFiles({
    name: "dish.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(akos.page.getByRole("img", { name: /Photo for/ })).toBeVisible();

  const admin = await signIn(browser, "admin");
  await admin.page.goto("/admin/menu");
  await expect(admin.page.getByRole("listitem", { name: "Jollof rice" })).toBeVisible();

  // The live socket connected under the policy (stock arrives live).
  await expect(ama.page.getByText("Reconnecting…")).toHaveCount(0);
  expect([...ama.blocked, ...ben.blocked, ...akos.blocked, ...admin.blocked]).toEqual([]);
});

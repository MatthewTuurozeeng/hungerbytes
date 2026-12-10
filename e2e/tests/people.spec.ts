import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE, E2E_DB, resetToday, signedInPage, sql } from "./helpers";

/** Accounts: the roster import, the admin's People screen, and the first login. */

const root = new URL("../..", import.meta.url).pathname;
const desktop = { viewport: { width: 1180, height: 820 }, isMobile: false, hasTouch: false };

function clean() {
  const who = "(SELECT id FROM users WHERE username LIKE 'e2e.%')";
  sql(
    ["meal_plan_topups", "meal_plan_accounts", "sessions"]
      .map((t) => `DELETE FROM ${t} WHERE user_id IN ${who}`)
      .concat("DELETE FROM users WHERE username LIKE 'e2e.%'")
      .join("; "),
  );
}

async function logIn(page: Page, username: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Student ID or username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

async function noAxeProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .exclude('[role="img"][aria-label="HungerBytes"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
}

test.describe("People", () => {
  test.beforeEach(async () => {
    clean();
    await resetToday();
  });
  test.afterAll(clean);

  test("the admin adds a student, who chooses a password, is topped up, and is turned off", async ({
    browser,
  }) => {
    const admin = await signedInPage(browser, "admin", desktop);
    await admin.getByRole("button", { name: "+ Add a person" }).click();
    await admin.getByLabel("Full name").fill("Efe Test");
    await admin.getByLabel("Username", { exact: true }).fill("e2e.efe");
    await admin.getByLabel("Student ID, 8 digits").fill("123");
    await admin.getByRole("button", { name: "Add person" }).click();
    await expect(admin.getByRole("alert")).toContainText("8 digits");
    await admin.getByLabel("Student ID, 8 digits").fill("99912027");
    await admin.getByRole("button", { name: "Add person" }).click();
    const card = admin.getByRole("status").filter({ hasText: "Give Efe Test" });
    await expect(card).toContainText("99912027");
    const password = /Password: (\S{6})/.exec((await card.textContent())!)![1]!;
    await noAxeProblems(admin);

    const phone = await (await browser.newContext({ baseURL: BASE })).newPage();
    await logIn(phone, "99912027", password);
    await expect(phone.getByRole("heading", { name: "Choose your own password" })).toBeVisible();
    await noAxeProblems(phone);
    await phone.goto("/menu"); // nowhere else to go
    await expect(phone.getByRole("heading", { name: "Choose your own password" })).toBeVisible();
    await phone.getByLabel("New password", { exact: true }).fill("jollof every day");
    await phone.getByLabel("New password again").fill("jollof every da");
    await phone.getByRole("button", { name: "Save and continue" }).click();
    await expect(phone.getByRole("alert")).toContainText("not the same");
    await phone.getByLabel("New password again").fill("jollof every day");
    await phone.getByRole("button", { name: "Save and continue" }).click();
    await expect(phone.getByRole("heading", { name: "Choose your own password" })).toBeHidden();
    await phone.goto("/");
    await expect(phone.getByRole("region", { name: "Meal Plan balance" })).toContainText(
      "GH₵ 110.00",
    );

    const row = admin.getByRole("listitem", { name: "Efe Test" });
    await row.getByRole("button", { name: "Top up" }).click();
    await row.getByLabel("Add to today's Meal Plan, GH₵").fill("12.50");
    await row.getByRole("button", { name: "Add", exact: true }).click();
    await expect(row).toContainText("GH₵ 122.50");
    // What happened shows in the row itself, where the admin is looking.
    await expect(row.getByRole("status")).toContainText(
      "GH₵ 12.50 added to Efe Test's Meal Plan for today.",
    );

    // The filters narrow the list: Efe is a student, Ben is counter staff.
    const show = admin.getByRole("group", { name: "Show" });
    await show.getByRole("button", { name: /^Students/ }).click();
    await expect(row).toBeVisible();
    await expect(admin.getByRole("listitem", { name: "Ben", exact: true })).toHaveCount(0);
    await show.getByRole("button", { name: /^Everyone/ }).click();

    // Turned off: the phone, left open, goes back to signed out by itself.
    await row.getByRole("button", { name: "Turn off" }).click();
    await row.getByRole("button", { name: "Yes, turn off" }).click();
    await expect(row).toContainText("Off");
    await expect(phone.getByRole("region", { name: "Meal Plan balance" })).toBeHidden();
    await logIn(phone, "99912027", "jollof every day");
    await expect(phone.getByRole("alert")).toContainText("turned off");
  });

  test("the import adds each person once, with logins that work", async ({ browser }) => {
    const dir = mkdtempSync(join(tmpdir(), "hb-people-"));
    const csv = join(dir, "roster.csv");
    const run = () =>
      execFileSync("npm", ["run", "people", "--", "--local", csv, ...E2E_DB.split(" ")], {
        cwd: root,
        encoding: "utf8",
      });
    const head = "username,name,student_id,role\n";
    writeFileSync(csv, `${head}e2e.ann,Ann O'Test,99922027,student\ne2e.kit,Kit Test,,kitchen\n`);
    const out = run();
    const file = /(\S+logins-local-\S+\.csv)/.exec(out)![1]!;
    try {
      const [, ann, kit] = readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .map((l) => l.split(","));
      expect(ann!.slice(0, 4)).toEqual(["Ann O'Test", "student", "99922027", "e2e.ann"]);
      for (const p of [ann!, kit!]) {
        const page = await (await browser.newContext({ baseURL: BASE })).newPage();
        await logIn(page, p[2]!, p[4]!);
        await expect(page.getByRole("heading", { name: "Choose your own password" })).toBeVisible();
      }
      const before = sql("SELECT password_hash FROM users WHERE username LIKE 'e2e.%'");
      expect(run()).toContain("2 already had an account");
      expect(sql("SELECT password_hash FROM users WHERE username LIKE 'e2e.%'")).toEqual(before);
      writeFileSync(
        csv,
        `${head}e2e.ok,Okay Test,99932027,student\ne2e.bad,Bad Test,99922027,student\n`,
      );
      expect(run).toThrow();
      expect(sql("SELECT id FROM users WHERE username = 'e2e.ok'")).toEqual([]);
    } finally {
      rmSync(file, { force: true });
      rmSync(dir, { recursive: true });
    }
  });
});

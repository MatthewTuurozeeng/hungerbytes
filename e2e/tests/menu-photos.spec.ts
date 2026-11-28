import { expect, test, type Page } from "@playwright/test";
import { resetToday, signedInPage } from "./helpers";

/** A real (tiny) PNG, so the tablet can open, crop and shrink it like a camera photo. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);
const photo = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });

const dish = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

test.describe("Menu pictures and new dishes", () => {
  test.beforeEach(resetToday);

  test("every dish on S3 has a picture, in Food, Sides & extras, Drinks and Takeout", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    for (const section of ["Food", "Sides & extras", "Drinks", "Takeout"]) {
      await expect(ama.getByRole("heading", { name: section })).toBeVisible();
    }
    for (const name of [
      "Jollof rice",
      "Kenkey platter",
      "Red red",
      "Sausages",
      "Water 1.5 L",
      "Malta Guinness",
      "Paper bag",
      "Takeaway container",
    ]) {
      await expect(dish(ama, name).locator("svg, img").first()).toBeVisible();
    }
    await expect(dish(ama, "Red red")).toContainText("Bean stew, fried plantain and gari");
  });

  test("the kitchen adds a dish with its (required) photo; a student's menu shows it without a refresh", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    await expect(dish(ama, "Jollof rice")).toBeVisible();

    const akos = await signedInPage(browser, "akos");
    await akos.getByRole("button", { name: "+ Add a dish" }).click();
    const form = akos.getByRole("form", { name: "Add a dish" });
    await form.getByLabel("Name").fill("Test waakye");
    await form.getByLabel(/Short description/).fill("With gari and egg");
    await form.getByRole("radio", { name: /Food/ }).click();
    await form.getByLabel("Price (GH₵)").fill("18.50");
    await form.getByLabel("Portions today").fill("25");

    // A photo of the food is needed: without one, nothing is added.
    await form.getByRole("button", { name: "Add to today's menu" }).click();
    await expect(form.getByRole("alert")).toHaveText(
      "Add a photo of the food. Students see it on the menu.",
    );
    await expect(dish(ama, "Test waakye")).toHaveCount(0);

    await form.getByLabel("Photo of the dish").setInputFiles(photo("waakye.png"));
    await expect(form.getByRole("img", { name: "Photo for Test waakye" })).toBeVisible();
    await form.getByRole("button", { name: "Add to today's menu" }).click();
    await expect(akos.getByText("Test waakye is on the menu.")).toBeVisible();
    await expect(dish(akos, "Test waakye")).toContainText("25 left");

    // On Ama's phone, no reload: the new dish, with its photo and price.
    const waakye = dish(ama, "Test waakye");
    await expect(waakye).toContainText("With gari and egg");
    await expect(waakye).toContainText("GH₵ 18.50");
    await expect(waakye.locator("img")).toHaveAttribute(
      "src",
      /\/api\/images\/menu\/test_waakye\?v=\d+/,
    );
    await waakye.getByRole("button", { name: "Add" }).click();
    await expect(waakye.getByRole("group", { name: /portions$/ })).toBeVisible();
  });

  test("the kitchen photographs jollof; the drawing is replaced everywhere", async ({
    browser,
  }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.goto("/menu");
    await expect(dish(ama, "Jollof rice").locator("img")).toHaveCount(0);

    const akos = await signedInPage(browser, "akos");
    await akos.getByLabel("Change the photo of Jollof rice").setInputFiles(photo("jollof.png"));
    await expect(akos.getByText("New photo for Jollof rice is on the menu.")).toBeVisible();

    const img = dish(ama, "Jollof rice").locator("img");
    await expect(img).toHaveAttribute("src", /^\/api\/images\/menu\/jollof\?v=\d+$/);
    const res = await ama.request.get((await img.getAttribute("src"))!);
    expect(res.headers()["content-type"]).toBe("image/jpeg");
  });
});

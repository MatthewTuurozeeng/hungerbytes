import { expect, test } from "@playwright/test";
import { apiAs, resetToday, signedInPage } from "./helpers";

/** Favourites: star dishes for quick access; sold-out and turned-off ones are handled. */

test.describe("Favourites", () => {
  test.beforeEach(resetToday);

  test("star dishes on the menu, find them from home, and order from them", async ({ browser }) => {
    const ama = await signedInPage(browser, "ama");
    await ama.getByRole("button", { name: "Start my order" }).click();
    await expect(ama).toHaveURL("/menu");

    // No favourites yet: no Favourites section button.
    const sections = ama.getByRole("group", { name: "Menu sections" });
    await expect(sections.getByRole("button", { name: "★ Favourites" })).toHaveCount(0);

    const star = (name: string) => ama.getByRole("button", { name: `Favourite: ${name}` });
    await star("Kenkey platter").click();
    await expect(star("Kenkey platter")).toHaveAttribute("aria-pressed", "true");
    await star("Boiled egg").click();

    await sections.getByRole("button", { name: "★ Favourites" }).click();
    await expect(ama.getByRole("listitem")).toHaveCount(2);
    await expect(ama.getByText("Kenkey platter")).toBeVisible();
    await expect(ama.getByText("Boiled egg")).toBeVisible();

    // Kept on the server: home lists them after a reload.
    await ama.goto("/");
    const card = ama.getByRole("region", { name: "★ Your favourites" });
    await expect(card).toContainText("Kenkey platter");
    await expect(card).toContainText("GH₵ 25.00");
    await card.getByRole("button", { name: "Order from favourites" }).click();

    // The menu opens on the favourites, ready to add.
    await expect(ama).toHaveURL("/menu");
    await expect(sections.getByRole("button", { name: "★ Favourites" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await ama.getByRole("button", { name: "Add" }).first().click();
    await expect(ama.getByRole("button", { name: /1 item · GH₵ 25\.00 · Review/ })).toBeVisible();

    // Unstar: it leaves the favourites at once.
    await star("Boiled egg").click();
    await expect(ama.getByText("Boiled egg")).toHaveCount(0);
  });

  test("a sold-out favourite says so; a turned-off one stays a favourite, listed apart", async ({
    browser,
  }) => {
    const student = await apiAs("ama");
    for (const id of ["jollof", "chicken", "egg"])
      expect((await student.put(`/api/me/favourites/${id}`)).status()).toBe(200);
    await student.dispose();
    const kitchen = await apiAs("akos");
    expect(
      (await kitchen.post("/api/kitchen/stock/chicken", { data: { action: "soldOut" } })).status(),
    ).toBe(200);
    await kitchen.dispose();
    const admin = await apiAs("admin");
    expect((await admin.patch("/api/admin/menu/egg", { data: { active: false } })).status()).toBe(
      200,
    );

    const ama = await signedInPage(browser, "ama");
    const card = ama.getByRole("region", { name: "★ Your favourites" });
    const line = (name: string) => card.getByRole("listitem").filter({ hasText: name });
    await expect(line("Jollof rice")).toContainText("GH₵ 15.00");
    await expect(line("Chicken thigh")).toContainText("Sold out today");
    await expect(line("Boiled egg")).toContainText("Not on today's menu");

    await card.getByRole("button", { name: "Order from favourites" }).click();
    // Sold out: still listed, marked, and can't be added.
    const chicken = ama.getByRole("listitem").filter({ hasText: "Chicken thigh" });
    await expect(chicken).toContainText("Sold out");
    await expect(chicken.getByRole("button", { name: "Add" })).toHaveCount(0);
    // Turned off: listed apart, still starred.
    const off = ama.getByRole("list", { name: "Favourites not on today's menu" });
    await expect(off).toContainText("Boiled egg");

    // The admin turns it back on: it is on the menu again, still a favourite.
    expect((await admin.patch("/api/admin/menu/egg", { data: { active: true } })).status()).toBe(
      200,
    );
    await admin.dispose();
    await expect(off).toHaveCount(0);
    const egg = ama.getByRole("listitem").filter({ hasText: "Boiled egg" });
    await expect(egg.getByRole("button", { name: "Add" })).toBeVisible();
    await expect(egg.getByRole("button", { name: "Favourite: Boiled egg" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Unstarring the sold-out one works too.
    await chicken.getByRole("button", { name: "Favourite: Chicken thigh" }).click();
    await expect(chicken).toHaveCount(0);
  });
});

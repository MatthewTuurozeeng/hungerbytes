import { MAX_PHOTO_BYTES, type KitchenItem, type MenuToday } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { newDishId, photoVersion } from "../src/hallmark/Hallmark";
import { seedPhotoVersion } from "../seed/sql";
import { call, connect, cookieFor, seed } from "./helpers";

beforeAll(seed);

const menu = async (username = "ama") =>
  (await (
    await call("/menu/today", { headers: { cookie: await cookieFor(username) } })
  ).json()) as MenuToday;

/** The K1 form: the dish's details and a photo (multipart), as the browser sends it. */
const addDish = async (
  body: Record<string, string | number>,
  username = "akos",
  photo: Blob | null = new Blob([jpeg(9)], { type: "image/jpeg" }),
) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(body)) form.set(k, String(v));
  if (photo) form.set("photo", photo, "dish.jpg");
  return call("/kitchen/menu", {
    method: "POST",
    headers: { cookie: await cookieFor(username) },
    body: form,
  });
};

const upload = async (itemId: string, bytes: Uint8Array, type = "image/jpeg", username = "akos") =>
  call(`/kitchen/menu/${itemId}/photo`, {
    method: "PUT",
    headers: { "content-type": type, cookie: await cookieFor(username) },
    body: bytes,
  });

/** A few bytes that start like a JPEG; enough for the server, which only stores them. */
const jpeg = (fill: number, size = 64) => {
  const b = new Uint8Array(size).fill(fill);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};

describe("the kitchen adds a dish", () => {
  it("goes on sale today with its photo, and every screen is told to load the menu again", async () => {
    const phone = await connect("ama");
    const res = await addDish({
      name: "Waakye",
      description: "With gari, spaghetti and egg",
      category: "main",
      pricePesewas: 1800,
      startingPortions: 25,
    });
    expect(res.status).toBe(201);
    const { id, items } = (await res.json()) as { id: string; items: KitchenItem[] };
    expect(id).toBe("waakye");
    expect(items.find((i) => i.id === "waakye")).toMatchObject({ left: 25, category: "main" });

    await phone.next((m) => m.t === "menu");
    phone.ws.close();

    const today = await menu();
    const waakye = today.items.find((i) => i.id === "waakye");
    expect(waakye).toEqual({
      id: "waakye",
      name: "Waakye",
      description: "With gari, spaghetti and egg",
      category: "main",
      pricePesewas: 1800,
      left: 25,
      soldOut: false,
      imageUrl: expect.stringMatching(/^\/api\/images\/menu\/waakye\?v=\d+$/),
    });
    // Students see it with the kitchen's photo from the start.
    const img = await call(waakye!.imageUrl!.slice(4));
    expect(img.status).toBe(200);
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(jpeg(9));
    // Last of the Food section, before the sides.
    const ids = today.items.map((i) => i.id);
    expect(ids.indexOf("waakye")).toBe(ids.indexOf("spaghetti") + 1);

    // And students can order it.
    const order = await call("/orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor("esi") },
      body: JSON.stringify({ itemIds: ["waakye"] }),
    });
    expect(order.status).toBe(201);
  });

  it("a name already in use is refused, however it is typed, and nothing is added", async () => {
    const before = (await menu()).items.length;
    const dish = { category: "main", pricePesewas: 2000, startingPortions: 5 };
    for (const name of ["Waakye", " WAAKYE! ", "jollof  RICE"]) {
      const res = await addDish({ name, ...dish });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: "name_taken", active: true });
    }
    expect((await menu()).items).toHaveLength(before);
  });

  it("the kitchen can't add a dish turned off", async () => {
    const res = await addDish({
      name: "Bissap",
      category: "drink",
      pricePesewas: 500,
      startingPortions: 8,
      active: "false",
    });
    expect(res.status).toBe(201);
    expect((await menu()).items.find((i) => i.id === "bissap")).toMatchObject({ left: 8 });
  });

  it("a new dish's ID comes from its name and is never reused", () => {
    expect(newDishId("Kelewele & groundnuts!", new Set())).toBe("kelewele_groundnuts");
    expect(newDishId("!!!", new Set(["dish"]))).toBe("dish_2");
  });

  it("refuses bad dishes, and only the kitchen can add", async () => {
    expect(
      (await addDish({ name: "", category: "main", pricePesewas: 100, startingPortions: 1 }))
        .status,
    ).toBe(400);
    expect(
      (await addDish({ name: "Tea", category: "hot", pricePesewas: 100, startingPortions: 1 }))
        .status,
    ).toBe(400);
    const body = { name: "Tea", category: "drink", pricePesewas: 300, startingPortions: 10 };
    expect((await addDish(body, "ama")).status).toBe(403);
    expect((await addDish(body, "ben")).status).toBe(403);
  });

  it("needs a photo of the food, and a real one", async () => {
    const body = { name: "Tea", category: "drink", pricePesewas: 300, startingPortions: 10 };
    const none = await addDish(body, "akos", null);
    expect(none.status).toBe(400);
    expect(await none.json()).toEqual({ error: "photo_required" });
    const fake = new Blob(["<html>"], { type: "image/jpeg" });
    expect((await addDish(body, "akos", fake)).status).toBe(415);
    const big = new Blob([jpeg(1, MAX_PHOTO_BYTES + 1)], { type: "image/jpeg" });
    expect((await addDish(body, "akos", big)).status).toBe(413);
    // Nothing was added.
    expect((await menu()).items.some((i) => i.name === "Tea")).toBe(false);
  });
});

describe("dish photos", () => {
  it("the kitchen's photo replaces the illustration, at a URL that changes with each photo", async () => {
    const res = await upload("jollof", jpeg(1));
    expect(res.status).toBe(200);
    let jollof = (await menu()).items.find((i) => i.id === "jollof")!;
    expect(jollof.imageUrl).toMatch(/^\/api\/images\/menu\/jollof\?v=\d+$/);
    const first = jollof.imageUrl!;

    // Photos are public and cached for good.
    const img = await call(first.slice(4));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect(img.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(jpeg(1));

    await upload("jollof", jpeg(2));
    jollof = (await menu()).items.find((i) => i.id === "jollof")!;
    // A new photo is a new URL, so no phone keeps showing the old one.
    expect(jollof.imageUrl).not.toBe(first);
    expect(new Uint8Array(await (await call(jollof.imageUrl!.slice(4))).arrayBuffer())).toEqual(
      jpeg(2),
    );
  });

  it("refuses files that aren't photos, are too big, or are for no dish", async () => {
    expect((await upload("egg", jpeg(1), "text/html")).status).toBe(415);
    expect((await upload("egg", new Uint8Array([1, 2, 3, 4]), "image/jpeg")).status).toBe(415);
    expect((await upload("egg", jpeg(1, MAX_PHOTO_BYTES + 1))).status).toBe(413);
    expect((await upload("pizza", jpeg(1))).status).toBe(404);
    expect((await upload("egg", jpeg(1), "image/jpeg", "ama")).status).toBe(403);
    expect((await call("/images/menu/egg")).status).toBe(404);
  });

  it("the photo version is saved with the dish", async () => {
    const row = await env.DB.prepare(
      "SELECT image_version AS v FROM menu_items WHERE id = 'jollof'",
    ).first<{ v: number }>();
    const jollof = (await menu()).items.find((i) => i.id === "jollof")!;
    expect(jollof.imageUrl).toBe(`/api/images/menu/jollof?v=${row!.v}`);
  });
});

describe("photo versions never repeat", () => {
  it("a new photo takes the upload time, or one more than the last", () => {
    const t = Date.UTC(2026, 10, 28, 12);
    expect(photoVersion(0, t)).toBe(t / 1000);
    expect(photoVersion(1, t)).toBe(t / 1000);
    // Two photos in the same second still differ.
    expect(photoVersion(t / 1000, t)).toBe(t / 1000 + 1);
    // After a cleared photo (version 0) the count does not start again at 1.
    expect(photoVersion(0, t)).not.toBe(1);
  });

  it("a seeded photo's version comes from its bytes", () => {
    const a = seedPhotoVersion("abc");
    expect(a).toBe(seedPhotoVersion("abc"));
    expect(a).not.toBe(seedPhotoVersion("abd"));
    expect(a).toBeGreaterThanOrEqual(2 ** 30);
    expect(a).toBeLessThan(2 ** 31);
  });
});

import { MAX_FAVOURITES, type Favourite, type MenuToday } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { call, cookieFor, seed } from "./helpers";

const as = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const list = async (username = "ama") =>
  ((await (await as(username, "GET", "/me/favourites")).json()) as { favourites: Favourite[] })
    .favourites;

beforeAll(seed);

describe("favourites", () => {
  it("starts empty; starring keeps the order they were starred in, with names", async () => {
    expect(await list()).toEqual([]);
    expect((await as("ama", "PUT", "/me/favourites/kenkey")).status).toBe(200);
    const res = await as("ama", "PUT", "/me/favourites/jollof");
    expect(await res.json()).toEqual({
      favourites: [
        { id: "kenkey", name: "Kenkey platter" },
        { id: "jollof", name: "Jollof rice" },
      ],
    });
  });

  it("starring twice changes nothing; unstarring takes it off, once", async () => {
    await as("ama", "PUT", "/me/favourites/jollof");
    expect((await list()).map((f) => f.id)).toEqual(["kenkey", "jollof"]);
    expect((await as("ama", "DELETE", "/me/favourites/kenkey")).status).toBe(200);
    expect((await as("ama", "DELETE", "/me/favourites/kenkey")).status).toBe(200);
    expect((await list()).map((f) => f.id)).toEqual(["jollof"]);
  });

  it("each student has their own", async () => {
    await as("kofi", "PUT", "/me/favourites/egg");
    expect((await list("kofi")).map((f) => f.id)).toEqual(["egg"]);
    expect((await list("ama")).map((f) => f.id)).toEqual(["jollof"]);
  });

  it("a dish turned off stays a favourite, and is off today's menu", async () => {
    expect((await as("admin", "PATCH", "/admin/menu/jollof", { active: false })).status).toBe(200);
    expect(await list()).toEqual([{ id: "jollof", name: "Jollof rice" }]);
    const menu = (await (await as("ama", "GET", "/menu/today")).json()) as MenuToday;
    expect(menu.items.some((i) => i.id === "jollof")).toBe(false);
    // An off dish can still be starred, or unstarred.
    expect((await as("ama", "PUT", "/me/favourites/jollof")).status).toBe(200);
    await as("admin", "PATCH", "/admin/menu/jollof", { active: true });
  });

  it("refuses unknown dishes and more than the most", async () => {
    const unknown = await as("ama", "PUT", "/me/favourites/nope");
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ error: "unknown_item" });

    const ids = (
      await env.DB.prepare("SELECT id FROM menu_items ORDER BY sort").all<{ id: string }>()
    ).results.map((r) => r.id);
    // Fill up to the most with made-up dishes, then one more is refused.
    for (let i = ids.length; i <= MAX_FAVOURITES; i++) {
      await env.DB.prepare(
        "INSERT INTO menu_items (id, name, category, price_pesewas, description, active, sort) VALUES (?, ?, 'food', 100, '', 1, 999)",
      )
        .bind(`extra${i}`, `Extra ${i}`)
        .run();
      ids.push(`extra${i}`);
    }
    for (const id of ids.slice(0, MAX_FAVOURITES)) await as("esi", "PUT", `/me/favourites/${id}`);
    const full = await as("esi", "PUT", `/me/favourites/${ids[MAX_FAVOURITES]}`);
    expect(full.status).toBe(409);
    expect(await full.json()).toEqual({ error: "too_many_favourites", max: MAX_FAVOURITES });
    // One already starred is still fine.
    expect((await as("esi", "PUT", `/me/favourites/${ids[0]}`)).status).toBe(200);
  });

  it("students only", async () => {
    expect((await as("ben", "GET", "/me/favourites")).status).toBe(403);
    expect((await call("/me/favourites")).status).toBe(401);
  });
});

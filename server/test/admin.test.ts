import {
  DEFAULT_SETTINGS,
  type AdminMenuItem,
  type CurrentOrder,
  type Live,
  type MenuToday,
  type Settings,
} from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, connect, cookieFor, seed, today } from "./helpers";

// Its own file, so Hallmark starts fresh with these settings: any wait at all
// means the virtual queue, and "come now" at 3 people left.
const N = 7;
const students = Array.from({ length: N }, (_, i) => `a${i + 1}`);
let sockets: Awaited<ReturnType<typeof connect>>[] = [];

beforeAll(async () => {
  await seed();
  const { passwordHash, salt } = await hashPassword("demo1234");
  await env.DB.batch([
    env.DB.prepare("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'"),
    ...students.flatMap((u) => [
      env.DB.prepare(
        "INSERT INTO users (id, username, display_name, role, password_hash, salt) VALUES (?, ?, ?, 'student', ?, ?)",
      ).bind(`u_${u}`, u, u.toUpperCase(), passwordHash, salt),
      env.DB.prepare(
        "INSERT INTO meal_plan_accounts (user_id, balance_pesewas) VALUES (?, 5000)",
      ).bind(`u_${u}`),
    ]),
  ]);
  await hallmark().reload();
});

const hallmark = () => getHallmark(env);
const as = async (username: string, path: string, init: RequestInit = {}) =>
  call(path, {
    ...init,
    headers: {
      ...(init.body && typeof init.body === "string" ? { "content-type": "application/json" } : {}),
      cookie: await cookieFor(username),
    },
  });
const putSettings = (s: Settings, username = "admin") =>
  as(username, "/admin/settings", { method: "PUT", body: JSON.stringify(s) });
const patchDish = (id: string, body: unknown, username = "admin") =>
  as(username, `/admin/menu/${id}`, { method: "PATCH", body: JSON.stringify(body) });
const menuItem = async (id: string) =>
  ((await (await as("esi", "/menu/today")).json()) as MenuToday).items.find((i) => i.id === id);

describe("A1 settings", () => {
  it("reads the settings; only the admin can", async () => {
    const res = await as("admin", "/admin/settings");
    expect(await res.json()).toEqual({ settings: { ...DEFAULT_SETTINGS, queueTriggerMinutes: 0 } });
    expect((await as("ben", "/admin/settings")).status).toBe(403);
    expect((await putSettings(DEFAULT_SETTINGS, "akos")).status).toBe(403);
  });

  it("refuses numbers out of range, and saves nothing", async () => {
    const res = await putSettings({ ...DEFAULT_SETTINGS, callAtPeopleLeft: 0 });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_request", issues: ["callAtPeopleLeft"] });
    expect((await hallmark().getSettings()).callAtPeopleLeft).toBe(3);
  });

  it('"come now" from 3 to 5 people left calls the students at 4 and 5 ahead at once', async () => {
    sockets = await Promise.all(students.map((u) => connect(u)));
    const orders: CurrentOrder[] = [];
    for (const u of students) {
      const r = await hallmark().confirmOrder(`u_${u}`, [{ itemId: "egg", qty: 1 }]);
      if (!r.ok) throw new Error(r.error);
      orders.push(r.order);
    }
    const statuses = async () =>
      (await hallmark().snapshot()).openOrders.map((o) => o.status).join(" ");
    // 0–3 ahead called; 4, 5 and 6 ahead waiting.
    expect(await statuses()).toBe("CALLED CALLED CALLED CALLED WAITING WAITING WAITING");

    const res = await putSettings({
      ...DEFAULT_SETTINGS,
      queueTriggerMinutes: 0,
      callAtPeopleLeft: 5,
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { settings: Settings }).settings.callAtPeopleLeft).toBe(5);

    // Saved, and in force before the response came back.
    expect(await statuses()).toBe("CALLED CALLED CALLED CALLED CALLED CALLED WAITING");
    await sockets[4]!.next((m) => m.t === "called");
    await sockets[5]!.next((m) => m.t === "called");
    expect(sockets[6]!.received.some((m) => m.t === "called")).toBe(false);
    const row = await env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'callAtPeopleLeft'",
    ).first<{ value: string }>();
    expect(row?.value).toBe("5");
    // Students and the counter load the menu again (S2 shows the queue threshold).
    await sockets[0]!.next((m) => m.t === "menu");
  });

  it("a shorter hold moves every deadline and the alarm, and expires orders already past it", async () => {
    const before = await hallmark().expiryAlarm();
    const open = (await hallmark().snapshot()).openOrders;
    // The last student confirmed 20 minutes ago.
    const old = new Date(Date.now() - 20 * 60_000).toISOString();
    await env.DB.prepare("UPDATE orders SET confirmed_at = ? WHERE id = ?")
      .bind(old, open.at(-1)!.id)
      .run();
    await hallmark().reload();

    const res = await putSettings({
      ...DEFAULT_SETTINGS,
      queueTriggerMinutes: 0,
      callAtPeopleLeft: 5,
      holdMinutes: 10,
      holdAfterCallMinutes: 8,
    });
    expect(res.status).toBe(200);

    const after = (await hallmark().snapshot()).openOrders;
    expect(after.length).toBe(open.length - 1);
    const status = await env.DB.prepare("SELECT status FROM orders WHERE id = ?")
      .bind(open.at(-1)!.id)
      .first<{ status: string }>();
    expect(status?.status).toBe("EXPIRED");
    await sockets[6]!.next((m) => m.t === "order" && m.status === "EXPIRED");

    // Everyone else hears a deadline at most 8 minutes after being called.
    const lastDeadline = (i: number) =>
      sockets[i]!.received.filter((m): m is Extract<Live, { t: "order" }> => m.t === "order").at(
        -1,
      )!.deadline;
    const called = after[0]!.calledAt!;
    expect(lastDeadline(0)).toBe(new Date(Date.parse(called) + 8 * 60_000).toISOString());
    expect(Date.parse((await hallmark().expiryAlarm())!)).toBeLessThan(Date.parse(before!));
    for (const s of sockets) s.ws.close();
  });
});

describe("A1 menu", () => {
  const dishes = async () =>
    ((await (await as("admin", "/admin/menu")).json()) as { items: AdminMenuItem[] }).items;

  it("lists every dish with its price, starting portions and whether it is on", async () => {
    const items = await dishes();
    expect(items).toHaveLength(20);
    expect(items[0]).toEqual({
      id: "jollof",
      name: "Jollof rice",
      description: "Smoky party-style jollof",
      category: "main",
      pricePesewas: 1500,
      active: true,
      startingPortions: 30,
      imageUrl: null,
    });
    expect((await as("akos", "/admin/menu")).status).toBe(403);
  });

  it("a new price is for new orders; an open order keeps what it was ordered at", async () => {
    const was = (await menuItem("malta"))!.pricePesewas;
    const r = await hallmark().confirmOrder("u_esi", [{ itemId: "malta", qty: 1 }]);
    if (!r.ok) throw new Error(r.error);
    const phone = await connect("ama");
    const res = await patchDish("malta", { pricePesewas: 900 });
    expect(res.status).toBe(200);
    expect(
      ((await res.json()) as { items: AdminMenuItem[] }).items.find((i) => i.id === "malta"),
    ).toMatchObject({ pricePesewas: 900 });
    await phone.next((m) => m.t === "menu");
    expect(await menuItem("malta")).toMatchObject({ pricePesewas: 900 });
    const current = (await (await as("esi", "/orders/current")).json()) as {
      order: CurrentOrder;
    };
    expect(current.order.totalPesewas).toBe(was);
    phone.ws.close();
  });

  it("turning a dish off takes it off today's menu; an open order with it can still be cancelled", async () => {
    const res = await patchDish("malta", { active: false });
    expect(res.status).toBe(200);
    expect(await menuItem("malta")).toBeUndefined();
    const current = (await (await as("esi", "/orders/current")).json()) as {
      order: CurrentOrder;
    };
    expect(current.order.items.map((i) => i.name)).toEqual(["Malta Guinness"]);
    expect((await as("esi", "/orders/current", { method: "DELETE" })).status).toBe(200);
    // Students can't order it.
    const order = await as("kofi", "/orders", {
      method: "POST",
      body: JSON.stringify({ itemIds: ["malta"] }),
    });
    expect(order.status).toBe(400);
  });

  it("turning it on puts it back; starting portions are for the next day", async () => {
    const left = (await menuItem("coke"))!.left;
    await patchDish("coke", { startingPortions: 12 });
    expect((await menuItem("coke"))!.left).toBe(left);

    // Malta was on sale today before, so it keeps today's count.
    await patchDish("malta", { active: true });
    expect(await menuItem("malta")).toMatchObject({ pricePesewas: 900, soldOut: false });

    // A dish never on sale today starts with its starting portions.
    await env.DB.prepare("DELETE FROM daily_stock WHERE date = ? AND item_id = 'cocktail'")
      .bind(today())
      .run();
    await patchDish("cocktail", { active: false });
    await patchDish("cocktail", { active: true, startingPortions: 7 });
    expect(await menuItem("cocktail")).toMatchObject({ left: 7 });
  });

  it("refuses unknown dishes and bad changes", async () => {
    expect((await patchDish("caviar", { active: false })).status).toBe(404);
    expect((await patchDish("coke", {})).status).toBe(400);
    expect((await patchDish("coke", { pricePesewas: 10 })).status).toBe(400);
    expect((await patchDish("coke", { active: false }, "akos")).status).toBe(403);
  });

  it("the admin adds a dish with its photo, like the kitchen", async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({
      name: "Waakye",
      category: "main",
      pricePesewas: "1800",
      startingPortions: "25",
    }))
      form.set(k, v);
    const noPhoto = await as("admin", "/admin/menu", { method: "POST", body: form });
    expect(noPhoto.status).toBe(400);
    const bytes = new Uint8Array(64).fill(7);
    bytes.set([0xff, 0xd8, 0xff, 0xe0]);
    form.set("photo", new Blob([bytes], { type: "image/jpeg" }), "dish.jpg");
    const res = await as("admin", "/admin/menu", { method: "POST", body: form });
    expect(res.status).toBe(201);
    expect(await menuItem("waakye")).toMatchObject({ left: 25, pricePesewas: 1800 });
  });

  const jpeg = () => {
    const bytes = new Uint8Array(64).fill(7);
    bytes.set([0xff, 0xd8, 0xff, 0xe0]);
    return bytes;
  };
  const add = (name: string, active: string) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({
      name,
      category: "main",
      pricePesewas: "1700",
      startingPortions: "9",
      active,
    }))
      form.set(k, v);
    form.set("photo", new Blob([jpeg()], { type: "image/jpeg" }), "dish.jpg");
    return as("admin", "/admin/menu", { method: "POST", body: form });
  };
  const putPhoto = async (id: string, username = "admin", bytes = jpeg()) =>
    call(`/admin/menu/${id}/photo`, {
      method: "PUT",
      headers: { "content-type": "image/jpeg", cookie: await cookieFor(username) },
      body: bytes,
    });

  it("a dish added off is not on sale until it is turned on, with its starting portions", async () => {
    expect((await add("Kelewele", "maybe")).status).toBe(400);
    expect((await add("Kelewele", "false")).status).toBe(201);
    expect(await menuItem("kelewele")).toBeUndefined();
    const stock = (await (await as("akos", "/kitchen/stock")).json()) as {
      items: { id: string }[];
    };
    expect(stock.items.some((i) => i.id === "kelewele")).toBe(false);
    expect((await dishes()).find((d) => d.id === "kelewele")).toMatchObject({
      active: false,
      startingPortions: 9,
    });
    await patchDish("kelewele", { active: true });
    expect(await menuItem("kelewele")).toMatchObject({ left: 9, pricePesewas: 1700 });
  });

  it("a name in use by a dish that is off is refused, and says so", async () => {
    await patchDish("kelewele", { active: false });
    const res = await add("kelewele", "true");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "name_taken", name: "Kelewele", active: false });
  });

  it("a different name with the same ID as a dish that is off gets its own ID", async () => {
    await env.DB.prepare(
      "UPDATE menu_items SET name = 'Spicy plantain' WHERE id = 'kelewele'",
    ).run();
    const res = await add("Kelewele", "true");
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: "kelewele_2" });
  });

  it("renaming a dish to another dish's name is refused; its own name is fine", async () => {
    expect((await patchDish("coke", { name: "jollof RICE" })).status).toBe(409);
    expect((await patchDish("coke", { name: "Coca-Cola" })).status).toBe(200);
  });

  it("the admin replaces a photo, of a dish that is on or off", async () => {
    for (const id of ["jollof", "kelewele"]) {
      const before = (await dishes()).find((d) => d.id === id)!.imageUrl;
      const res = await putPhoto(id);
      expect(res.status).toBe(200);
      const { items } = (await res.json()) as { items: AdminMenuItem[] };
      const after = items.find((d) => d.id === id)!.imageUrl!;
      expect(after).not.toBe(before);
      expect((await call(after.slice(4))).status).toBe(200);
    }
    expect((await putPhoto("caviar")).status).toBe(404);
    expect((await putPhoto("jollof", "akos")).status).toBe(403);
    expect((await putPhoto("jollof", "admin", new Uint8Array([1, 2, 3, 4]))).status).toBe(415);
    expect((await putPhoto("jollof", "admin", new Uint8Array(2 * 1024 * 1024))).status).toBe(413);
  });
});

describe("timing log export", () => {
  it("one row per order that day, with each step and the seconds at the counter", async () => {
    const r = await hallmark().confirmOrder("u_kofi", [{ itemId: "egg", qty: 1 }]);
    if (!r.ok) throw new Error(r.error);
    const typedAt = new Date(Date.now() - 3000).toISOString();
    await as("ben", `/counter/orders/by-pin/${r.order.pin}?typedAt=${typedAt}`);
    await as("ben", `/counter/orders/${r.order.id}/charge`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    await as("ben", `/counter/orders/${r.order.id}/printed`, { method: "POST" });

    const res = await as("admin", `/admin/timing-log.csv?date=${today()}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="hungerbytes-timing-${today()}.csv"`,
    );
    const lines = (await res.text()).trim().split("\r\n");
    expect(lines[0]).toBe(
      "order,ticket,status,payment,confirmed,called,pin typed,found,charged,printed,seconds at counter",
    );
    const kofi = lines.find((l) => l.startsWith(r.order.id))!.split(",");
    expect(kofi[1]).toBe(String(r.order.ticket));
    expect(kofi.slice(2, 4)).toEqual(["PAID", "meal_plan"]);
    expect(kofi[6]).toBe(typedAt);
    expect(kofi.slice(7, 10).every((t) => t.startsWith(today()))).toBe(true);
    expect(Number(kofi[10])).toBeGreaterThanOrEqual(3);
    // Every order today has a row, paid or not.
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE date = ?")
      .bind(today())
      .first<{ n: number }>();
    expect(lines.length - 1).toBe(count!.n);
  });

  it("another day has just the header; a bad date and other roles are refused", async () => {
    const res = await as("admin", "/admin/timing-log.csv?date=2020-01-01");
    expect((await res.text()).trim().split("\r\n")).toHaveLength(1);
    expect((await as("admin", "/admin/timing-log.csv?date=today")).status).toBe(400);
    expect((await as("admin", "/admin/timing-log.csv")).status).toBe(400);
    expect((await as("ben", `/admin/timing-log.csv?date=${today()}`)).status).toBe(403);
  });
});

import type { ChargeReceipt, CounterOrder, CurrentOrder } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, connect, cookieFor, seed } from "./helpers";

/** C2 · Edit order: the counter adds or changes items before charging. */

let kofi: CurrentOrder;

const req = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ben = (method: string, path: string, body?: unknown) => req("ben", method, path, body);
const edit = (orderId: string, itemIds: string[]) =>
  ben("PUT", `/counter/orders/${orderId}/items`, { itemIds });
const left = async (id: string) =>
  (await getHallmark(env).snapshot()).stock.find((s) => s.id === id)!.left;

beforeAll(async () => {
  await seed();
  const res = await req("kofi", "POST", "/orders", { itemIds: ["egg"] });
  expect(res.status).toBe(201);
  kofi = ((await res.json()) as { order: CurrentOrder }).order;
});

describe("PUT /counter/orders/:id/items", () => {
  it("adds a drink and a paper bag: stock is taken, the phone gets the new items", async () => {
    const coke = await left("coke");
    const bag = await left("paper_bag");
    const phone = await connect("kofi");

    const res = await edit(kofi.id, ["egg", "coke", "paper_bag"]);
    expect(res.status).toBe(200);
    const { order } = (await res.json()) as { order: CounterOrder };
    expect(order).toMatchObject({
      id: kofi.id,
      pin: kofi.pin,
      ticket: kofi.ticket,
      totalPesewas: 1500,
      balancePesewas: 1500,
    });
    expect(order.items.map((i) => i.itemId).sort()).toEqual(["coke", "egg", "paper_bag"]);

    expect(await left("coke")).toBe(coke - 1);
    expect(await left("paper_bag")).toBe(bag - 1);
    const m = await phone.next((x) => x.t === "order" && (x.items?.length ?? 0) === 3);
    expect(m).toMatchObject({ t: "order", totalPesewas: 1500 });
    phone.ws.close();

    // Kofi's own view agrees.
    const current = await req("kofi", "GET", "/orders/current");
    expect(((await current.json()) as { order: CurrentOrder }).order.totalPesewas).toBe(1500);
  });

  it("swaps items: removed portions go back", async () => {
    const coke = await left("coke");
    const jollof = await left("jollof");
    const res = await edit(kofi.id, ["egg", "jollof", "paper_bag"]);
    expect(res.status).toBe(200);
    expect(await left("coke")).toBe(coke + 1);
    expect(await left("jollof")).toBe(jollof - 1);
  });

  it("does not check the balance: the counter can take the difference", async () => {
    // GH₵ 5 + 15 + 2 + 8 = GH₵ 30.00, Kofi has GH₵ 15.00.
    const res = await edit(kofi.id, ["egg", "jollof", "paper_bag", "coke"]);
    expect(res.status).toBe(200);
    expect((await res.json()) as { order: CounterOrder }).toMatchObject({
      order: { totalPesewas: 3000, balancePesewas: 1500 },
    });
  });

  it("refuses bad lists, unknown and sold-out items, and keeps the order", async () => {
    expect((await edit(kofi.id, [])).status).toBe(400);
    expect((await edit(kofi.id, ["egg", "egg"])).status).toBe(400);
    const unknown = await edit(kofi.id, ["egg", "caviar"]);
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ error: "unknown_item", itemId: "caviar" });

    await req("akos", "POST", "/kitchen/stock/redred", { action: "soldOut" });
    const sold = await edit(kofi.id, ["egg", "redred"]);
    expect(sold.status).toBe(409);
    expect(await sold.json()).toMatchObject({ error: "sold_out", itemId: "redred" });

    const snap = await getHallmark(env).snapshot();
    const items = snap.openOrders.find((o) => o.id === kofi.id)!.items.map((i) => i.itemId);
    expect(items.sort()).toEqual(["coke", "egg", "jollof", "paper_bag"]);
  });

  it("only the counter can do it", async () => {
    expect(
      (await req("kofi", "PUT", `/counter/orders/${kofi.id}/items`, { itemIds: ["egg"] })).status,
    ).toBe(403);
    expect((await edit("no-such-order", ["egg"])).status).toBe(404);
  });

  it("the charge is the edited total, and the receipt carries the student ID", async () => {
    const res = await ben("POST", `/counter/orders/${kofi.id}/charge`, { payDifference: "cash" });
    expect(res.status).toBe(200);
    const { receipt } = (await res.json()) as { receipt: ChargeReceipt };
    expect(receipt).toMatchObject({
      orderId: kofi.id,
      studentId: "51242026",
      totalPesewas: 3000,
      mealPlanPesewas: 1500,
      differencePesewas: 1500,
      differenceMethod: "cash",
    });
    expect(receipt.items).toHaveLength(4);

    // A paid order can't be edited any more.
    const after = await edit(kofi.id, ["egg"]);
    expect(after.status).toBe(409);
    expect(await after.json()).toMatchObject({ error: "already_paid" });
  });
});

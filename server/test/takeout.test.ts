import type { CurrentOrder, MenuToday } from "@hungerbytes/core";
import { beforeAll, describe, expect, it } from "vitest";
import { call, cookieFor, seed } from "./helpers";

beforeAll(seed);

const left = async (id: string) => {
  const res = await call("/menu/today", { headers: { cookie: await cookieFor("esi") } });
  return ((await res.json()) as MenuToday).items.find((i) => i.id === id)!.left;
};

describe("takeout", () => {
  it("a student adds a paper bag and a takeaway container to their meal, GH₵ 2.00 each", async () => {
    const bags = await left("paper_bag");
    const plates = await left("plate");
    const res = await call("/orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor("esi") },
      body: JSON.stringify({ itemIds: ["jollof", "paper_bag", "plate"] }),
    });
    expect(res.status).toBe(201);
    const { order } = (await res.json()) as { order: CurrentOrder };
    expect(order.totalPesewas).toBe(1500 + 200 + 200);
    expect(order.items.map((i) => i.name)).toEqual([
      "Jollof rice",
      "Paper bag",
      "Takeaway container",
    ]);
    expect(await left("paper_bag")).toBe(bags - 1);
    expect(await left("plate")).toBe(plates - 1);
  });
});

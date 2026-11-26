import { describe, expect, it } from "vitest";
import { applyEdit, isLow, release, take, type Stock } from "../src";

const stock = (over: Partial<Record<string, { left: number; soldOut?: boolean }>> = {}): Stock => {
  const base = { jollof: 30, chicken: 30, fish: 30, egg: 30, waakye: 30, banku: 30 };
  const out: Record<string, { left: number; soldOut: boolean }> = {};
  for (const [id, left] of Object.entries(base)) out[id] = { left, soldOut: false };
  for (const [id, v] of Object.entries(over))
    if (v) out[id] = { left: v.left, soldOut: v.soldOut ?? false };
  return out;
};

describe("take", () => {
  it("the 6th order cannot take the last of 5 chickens", () => {
    let s = stock({ chicken: { left: 5 } });
    for (let i = 1; i <= 5; i++) {
      const r = take(s, ["chicken"]);
      expect(r.ok, `order ${i}`).toBe(true);
      if (r.ok) s = r.value;
    }
    expect(s.chicken?.left).toBe(0);
    expect(take(s, ["chicken"])).toEqual({ ok: false, error: "sold_out", itemId: "chicken" });
  });

  it("is all or nothing", () => {
    const s = stock({ waakye: { left: 10, soldOut: true } });
    const r = take(s, ["jollof", "waakye"]);
    expect(r).toEqual({ ok: false, error: "sold_out", itemId: "waakye" });
    expect(s.jollof?.left).toBe(30);
  });

  it("refuses items not on the menu", () => {
    expect(take(stock(), ["pizza"])).toMatchObject({
      ok: false,
      error: "unknown_item",
      itemId: "pizza",
    });
  });

  it("does not change the stock it was given", () => {
    const s = stock();
    take(s, ["jollof"]);
    expect(s.jollof?.left).toBe(30);
  });
});

describe("release", () => {
  it("gives portions back and ignores unknown items", () => {
    const s = release(stock({ chicken: { left: 0 } }), ["chicken", "pizza"]);
    expect(s.chicken?.left).toBe(1);
    expect(s.pizza).toBeUndefined();
  });
});

describe("applyEdit", () => {
  it("swapping chicken for fish: chicken +1, fish −1", () => {
    const r = applyEdit(stock(), ["jollof", "chicken"], ["jollof", "fish"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.chicken?.left).toBe(31);
    expect(r.value.fish?.left).toBe(29);
    expect(r.value.jollof?.left).toBe(30);
  });

  it("changes nothing if the added item is sold out", () => {
    const r = applyEdit(stock({ fish: { left: 0 } }), ["chicken"], ["fish"]);
    expect(r).toMatchObject({ ok: false, error: "sold_out", itemId: "fish" });
  });

  it("can swap into the portion it just freed", () => {
    expect(applyEdit(stock({ chicken: { left: 0 } }), ["chicken"], ["chicken"]).ok).toBe(true);
  });
});

describe("isLow", () => {
  it("is low at 5 or fewer, but not at 0 or sold out", () => {
    expect(isLow({ left: 5, soldOut: false })).toBe(true);
    expect(isLow({ left: 6, soldOut: false })).toBe(false);
    expect(isLow({ left: 0, soldOut: false })).toBe(false);
    expect(isLow({ left: 3, soldOut: true })).toBe(false);
  });
});

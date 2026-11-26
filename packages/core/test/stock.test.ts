import { describe, expect, it } from "vitest";
import { applyEdit, isLow, kitchenAction, release, take, type Stock } from "../src";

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

describe("kitchenAction (K1)", () => {
  const lvl = (left: number, soldOut = false) => ({ left, soldOut });

  it("+20 adds a pan, and undo takes it off again", () => {
    const r = kitchenAction(lvl(3), { action: "add", amount: 20 }, null);
    expect(r).toEqual({ ok: true, value: { level: lvl(23), undo: { kind: "count", delta: 20 } } });
    if (!r.ok) return;
    const u = kitchenAction(r.value.level, { action: "undo" }, r.value.undo);
    expect(u).toEqual({ ok: true, value: { level: lvl(3), undo: null } });
  });

  it("undo keeps orders taken since the change", () => {
    // Kitchen adds 20 (3 → 23), then two orders take a portion each (→ 21).
    const u = kitchenAction(lvl(21), { action: "undo" }, { kind: "count", delta: 20 });
    expect(u.ok && u.value.level.left).toBe(1);
  });

  it("−1 stops at 0, and refuses when there are none left", () => {
    expect(kitchenAction(lvl(1), { action: "remove", amount: 1 }, null)).toMatchObject({
      ok: true,
      value: { level: lvl(0) },
    });
    expect(kitchenAction(lvl(2), { action: "remove", amount: 5 }, null)).toMatchObject({
      ok: true,
      value: { level: lvl(0), undo: { kind: "count", delta: -2 } },
    });
    expect(kitchenAction(lvl(0), { action: "remove", amount: 1 }, null)).toEqual({
      ok: false,
      error: "none_left",
    });
  });

  it("typing an exact count can be undone", () => {
    const r = kitchenAction(lvl(9), { action: "set", count: 40 }, null);
    expect(r).toMatchObject({ ok: true, value: { level: lvl(40), undo: { delta: 31 } } });
  });

  it("sold out keeps the count, and undo brings the item back", () => {
    const r = kitchenAction(lvl(12), { action: "soldOut" }, null);
    expect(r).toEqual({ ok: true, value: { level: lvl(12, true), undo: { kind: "soldOut" } } });
    // Even when the last action is unknown (e.g. marked sold out on another tablet).
    expect(kitchenAction(lvl(12, true), { action: "undo" }, null)).toEqual({
      ok: true,
      value: { level: lvl(12), undo: null },
    });
  });

  it("nothing to undo", () => {
    expect(kitchenAction(lvl(5), { action: "undo" }, null)).toEqual({
      ok: false,
      error: "nothing_to_undo",
    });
    expect(kitchenAction(lvl(5), { action: "undo" }, { kind: "soldOut" })).toEqual({
      ok: false,
      error: "nothing_to_undo",
    });
  });
});

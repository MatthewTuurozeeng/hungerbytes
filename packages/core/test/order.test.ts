import { describe, expect, it } from "vitest";
import {
  MAX_PER_ITEM,
  ORDER_STATUSES,
  canMove,
  diffItems,
  editOrder,
  isOpen,
  orderTotal,
  portions,
  releasesStock,
} from "../src";
import { line, menu, order } from "./fixtures";

describe("canMove", () => {
  it.each([
    ["WAITING", "CALLED"],
    ["WAITING", "PAID"],
    ["WAITING", "CANCELLED"],
    ["WAITING", "EXPIRED"],
    ["CALLED", "PAID"],
    ["CALLED", "CANCELLED"],
    ["CALLED", "EXPIRED"],
    ["PAID", "COLLECTED"],
  ] as const)("allows %s → %s", (from, to) => expect(canMove(from, to)).toBe(true));

  it.each([
    ["CALLED", "WAITING"],
    ["PAID", "CANCELLED"],
    ["PAID", "EXPIRED"],
    ["PAID", "WAITING"],
    ["EXPIRED", "PAID"],
    ["CANCELLED", "CALLED"],
    ["COLLECTED", "PAID"],
  ] as const)("refuses %s → %s", (from, to) => expect(canMove(from, to)).toBe(false));

  it("final statuses go nowhere", () => {
    for (const from of ["COLLECTED", "CANCELLED", "EXPIRED"] as const)
      for (const to of ORDER_STATUSES) expect(canMove(from, to)).toBe(false);
  });
});

describe("status helpers", () => {
  it("only WAITING and CALLED are in the queue", () => {
    expect(ORDER_STATUSES.filter(isOpen)).toEqual(["WAITING", "CALLED"]);
  });
  it("only CANCELLED and EXPIRED return portions", () => {
    expect(ORDER_STATUSES.filter(releasesStock)).toEqual(["CANCELLED", "EXPIRED"]);
  });
});

describe("editOrder", () => {
  it("editing an order keeps its PIN and ticket", () => {
    const before = order({ status: "WAITING" });
    const r = editOrder(before, [line(menu.jollof), line(menu.fish)]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.pin).toBe(before.pin);
    expect(r.value.ticket).toBe(before.ticket);
    expect(r.value.status).toBe(before.status);
    expect(r.value.confirmedAt).toBe(before.confirmedAt);
    expect(r.value.items.map((i) => i.itemId)).toEqual(["jollof", "fish"]);
    expect(orderTotal(r.value.items)).toBe(3500);
  });

  it("quantities: two balls of fufu count twice in the total", () => {
    const r = editOrder(order(), [line(menu.jollof, 2), line(menu.egg, 3)]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(orderTotal(r.value.items)).toBe(
      2 * menu.jollof.pricePesewas + 3 * menu.egg.pricePesewas,
    );
  });

  it("refuses a quantity of 0, a fraction, or over the most per item", () => {
    for (const qty of [0, 1.5, MAX_PER_ITEM + 1]) {
      expect(editOrder(order(), [line(menu.egg, qty)])).toMatchObject({
        ok: false,
        error: "bad_quantity",
      });
    }
    expect(editOrder(order(), [line(menu.egg, MAX_PER_ITEM)]).ok).toBe(true);
  });

  it("is blocked once the order is PAID", () => {
    expect(editOrder(order({ status: "PAID" }), [line(menu.egg)])).toEqual({
      ok: false,
      error: "not_editable",
    });
  });

  it("refuses an empty order and duplicate items", () => {
    expect(editOrder(order(), [])).toMatchObject({ ok: false, error: "empty_order" });
    expect(editOrder(order(), [line(menu.egg), line(menu.egg)])).toMatchObject({
      ok: false,
      error: "duplicate_item",
    });
  });
});

describe("diffItems", () => {
  it("counts portions: 1 → 3 fufu adds two, 3 → 1 water gives two back", () => {
    expect(
      diffItems(["fufu", "water", "water", "water"], ["fufu", "fufu", "fufu", "water"]),
    ).toEqual({
      removed: ["water", "water"],
      added: ["fufu", "fufu"],
    });
  });

  it("portions lists one entry per portion", () => {
    expect(
      portions([
        { itemId: "fufu", qty: 2 },
        { itemId: "egg", qty: 1 },
      ]),
    ).toEqual(["fufu", "fufu", "egg"]);
  });

  it("finds what a swap removes and adds", () => {
    expect(diffItems(["jollof", "chicken"], ["jollof", "fish"])).toEqual({
      removed: ["chicken"],
      added: ["fish"],
    });
  });
});

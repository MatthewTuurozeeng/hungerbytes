import { describe, expect, it } from "vitest";
import {
  canAfford,
  canAffordItems,
  cartTotal,
  formatGhs,
  leftLabel,
  pricedItems,
  remaining,
  type MenuItem,
} from "../src";
import { menu } from "./fixtures";

const AMA = 3000; // GH₵ 30.00

describe("balance", () => {
  it("Ama (GH₵ 30) adds jollof + chicken, then cannot add an egg", () => {
    const cart: MenuItem[] = [];
    expect(canAfford(AMA, cart, menu.jollof)).toBe(true);
    cart.push(menu.jollof);
    expect(canAfford(AMA, cart, menu.chicken)).toBe(true);
    cart.push(menu.chicken);
    expect(remaining(AMA, cart)).toBe(0);
    expect(canAfford(AMA, cart, menu.egg)).toBe(false);
    expect(leftLabel(AMA, cart)).toBe("GH₵ 0.00 left");
  });

  it("an item that costs exactly the remaining balance is affordable", () => {
    expect(canAfford(2000, [menu.jollof], menu.egg)).toBe(true);
  });

  it("Kofi (GH₵ 15) cannot afford banku", () => {
    expect(canAfford(1500, [], menu.banku)).toBe(false);
  });

  it("checks a whole cart, e.g. after the balance changed", () => {
    expect(canAffordItems(3000, [menu.jollof, menu.chicken])).toBe(true);
    expect(canAffordItems(2900, [menu.jollof, menu.chicken])).toBe(false);
  });

  it("totals and prices by id", () => {
    const items = pricedItems(Object.values(menu), ["jollof", "fish", "nope"]);
    expect(items.map((i) => i.id)).toEqual(["jollof", "fish"]);
    expect(cartTotal(items)).toBe(3500);
  });
});

describe("formatGhs", () => {
  it.each([
    [1500, "GH₵ 15.00"],
    [11000, "GH₵ 110.00"],
    [5, "GH₵ 0.05"],
    [0, "GH₵ 0.00"],
    [-250, "−GH₵ 2.50"],
  ])("%i → %s", (p, s) => expect(formatGhs(p)).toBe(s));
});

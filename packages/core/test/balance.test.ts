import { describe, expect, it } from "vitest";
import {
  canAfford,
  canAffordItems,
  cartTotal,
  formatGhs,
  leftLabel,
  remaining,
  splitPayment,
  topUpFor,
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

  it("totals a cart", () => {
    expect(cartTotal([menu.jollof, menu.fish])).toBe(3500);
  });
});

describe("top-up: the Meal Plan pays what it can, cash or MoMo the rest", () => {
  it("GH₵ 10.00 left and a GH₵ 15.00 chicken: Meal Plan 10, top-up 5", () => {
    expect(splitPayment(1000, [menu.chicken])).toEqual({ mealPlan: 1000, topUp: 500 });
    expect(leftLabel(1000, [menu.chicken])).toBe("GH₵ 0.00 left · +GH₵ 5.00");
  });

  it("no top-up while the balance covers the order", () => {
    expect(splitPayment(AMA, [menu.jollof])).toEqual({ mealPlan: 1500, topUp: 0 });
    expect(leftLabel(AMA, [menu.jollof])).toBe("GH₵ 15.00 left");
  });

  it("nothing left on the Meal Plan: the whole order is the top-up", () => {
    expect(splitPayment(0, [menu.jollof])).toEqual({ mealPlan: 0, topUp: 1500 });
  });

  it("says what one more dish would add to the top-up", () => {
    expect(topUpFor(1000, [], menu.chicken)).toBe(500);
    expect(topUpFor(1000, [menu.chicken], menu.jollof)).toBe(1500);
    expect(topUpFor(AMA, [], menu.jollof)).toBe(0);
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

import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  LoginBody,
  OrderBody,
  PinParam,
  SettingsBody,
  StockActionBody,
  ChargeBody,
  FindByPinQuery,
  KitchenDishBody,
  WalkupBody,
} from "../src";

describe("schemas", () => {
  it("login trims and lower-cases the username", () => {
    expect(LoginBody.parse({ username: " Ama ", password: "demo1234" }).username).toBe("ama");
    expect(LoginBody.safeParse({ username: "", password: "x" }).success).toBe(false);
  });

  it("an order needs at least one item, each once", () => {
    expect(OrderBody.safeParse({ itemIds: ["jollof", "chicken"] }).success).toBe(true);
    expect(OrderBody.safeParse({ itemIds: [] }).success).toBe(false);
    expect(OrderBody.safeParse({ itemIds: ["egg", "egg"] }).success).toBe(false);
    // With quantities: each item once, 1 to MAX_PER_ITEM portions.
    expect(OrderBody.parse({ itemIds: ["egg"] })).toEqual({ items: [{ itemId: "egg", qty: 1 }] });
    expect(OrderBody.safeParse({ items: [{ itemId: "fufu", qty: 2 }] }).success).toBe(true);
    expect(OrderBody.safeParse({ items: [{ itemId: "egg", qty: 0 }] }).success).toBe(false);
    expect(OrderBody.safeParse({ items: [{ itemId: "egg", qty: 11 }] }).success).toBe(false);
    expect(OrderBody.safeParse({ items: [{ itemId: "egg", qty: 1.5 }] }).success).toBe(false);
    // A top-up for what the Meal Plan doesn't cover: cash or MoMo, nothing else.
    expect(OrderBody.parse({ items: [{ itemId: "chicken", qty: 1 }], topUp: "momo" }).topUp).toBe(
      "momo",
    );
    expect(
      OrderBody.safeParse({ items: [{ itemId: "chicken", qty: 1 }], topUp: "card" }).success,
    ).toBe(false);
    expect(
      OrderBody.safeParse({
        items: [
          { itemId: "egg", qty: 1 },
          { itemId: "egg", qty: 2 },
        ],
      }).success,
    ).toBe(false);
    expect(OrderBody.safeParse({ items: [] }).success).toBe(false);
  });

  it("PIN param accepts '482 19' and refuses 4 digits", () => {
    expect(PinParam.parse({ pin: "482 19" }).pin).toBe("48219");
    expect(PinParam.safeParse({ pin: "4821" }).success).toBe(false);
  });

  it("walk-up needs cash or momo", () => {
    const items = [{ itemId: "jollof", qty: 2 }];
    expect(WalkupBody.safeParse({ items, paymentMethod: "cash" }).success).toBe(true);
    expect(WalkupBody.safeParse({ items, paymentMethod: "meal_plan" }).success).toBe(false);
  });

  it("kitchen actions", () => {
    expect(StockActionBody.parse({ action: "add", amount: 20 })).toEqual({
      action: "add",
      amount: 20,
    });
    expect(StockActionBody.safeParse({ action: "add", amount: -1 }).success).toBe(false);
    expect(StockActionBody.parse({ action: "remove", amount: 1 })).toEqual({
      action: "remove",
      amount: 1,
    });
    expect(StockActionBody.safeParse({ action: "set", count: -1 }).success).toBe(false);
    expect(StockActionBody.safeParse({ action: "explode" }).success).toBe(false);
  });

  it("default settings are valid settings", () => {
    expect(SettingsBody.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("counter schemas", () => {
  it("charge defaults to no removals and needs cash or momo for the difference", () => {
    expect(ChargeBody.parse({})).toEqual({ removeItemIds: [] });
    expect(ChargeBody.parse({ removeItemIds: ["egg"], payDifference: "momo" })).toEqual({
      removeItemIds: ["egg"],
      payDifference: "momo",
    });
    expect(ChargeBody.safeParse({ payDifference: "meal_plan" }).success).toBe(false);
    expect(ChargeBody.safeParse({ payAll: "cash" }).success).toBe(true);
    expect(ChargeBody.safeParse({ payAll: "meal_plan" }).success).toBe(false);
    expect(ChargeBody.safeParse({ payAll: "cash", payDifference: "momo" }).success).toBe(false);
  });

  it("typedAt must be an ISO time", () => {
    expect(FindByPinQuery.safeParse({ typedAt: "2026-11-26T12:00:00.000Z" }).success).toBe(true);
    expect(FindByPinQuery.safeParse({ typedAt: "noon" }).success).toBe(false);
    expect(FindByPinQuery.parse({})).toEqual({});
  });
});

describe("kitchen dish", () => {
  it("needs a name, a section and a price; description is optional", () => {
    expect(
      KitchenDishBody.parse({
        name: " Waakye ",
        category: "main",
        pricePesewas: 1800,
        startingPortions: 25,
      }),
    ).toEqual({
      name: "Waakye",
      description: "",
      category: "main",
      pricePesewas: 1800,
      startingPortions: 25,
    });
    expect(
      KitchenDishBody.safeParse({
        name: "X",
        category: "main",
        pricePesewas: 100,
        startingPortions: 1,
      }).success,
    ).toBe(false);
    expect(
      KitchenDishBody.safeParse({
        name: "Tea",
        category: "hot",
        pricePesewas: 100,
        startingPortions: 1,
      }).success,
    ).toBe(false);
  });
});

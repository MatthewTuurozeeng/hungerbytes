import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  LoginBody,
  OrderBody,
  PinParam,
  SettingsBody,
  StockActionBody,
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

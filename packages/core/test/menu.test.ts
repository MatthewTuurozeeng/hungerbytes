import { describe, expect, it } from "vitest";
import { dishKey } from "../src";

describe("dishKey", () => {
  it.each([
    ["Jollof rice", "  JOLLOF   Rice "],
    ["Coca-Cola", "coca cola"],
    ["Saut\u00e9ed plantain", "Sauteed plantain"],
  ])("%s is the same dish as %s", (a, b) => expect(dishKey(a)).toBe(dishKey(b)));

  it.each([
    ["Water 0.5 L", "Water 1.5 L"],
    ["Fried rice", "Plain rice"],
    ["!!!", "???"],
  ])("%s is not %s", (a, b) => expect(dishKey(a)).not.toBe(dishKey(b)));
});

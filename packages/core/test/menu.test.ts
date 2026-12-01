import { describe, expect, it } from "vitest";
import { dishKey, searchDishes } from "../src";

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

describe("searchDishes", () => {
  const menu = [
    { name: "Jollof rice", description: "Smoky party-style jollof" },
    { name: "Fried rice", description: "With mixed vegetables" },
    { name: "Indomie noodles", description: "Stir-fried with egg" },
    { name: "Boiled egg", description: "Hard boiled" },
    { name: "Coca-Cola", description: "Chilled, 350 ml" },
    { name: "Water 0.5 L", description: "Still water" },
  ];
  const names = (q: string) => searchDishes(menu, q).found.map((d) => d.name);

  it.each([
    ["rice", ["Jollof rice", "Fried rice"]],
    ["JOL", ["Jollof rice"]],
    ["rice jollof", ["Jollof rice"]],
    ["egg", ["Indomie noodles", "Boiled egg"]],
    ["coca cola", ["Coca-Cola"]],
    ["cocacola", ["Coca-Cola"]],
    ["0.5", ["Water 0.5 L"]],
    ["ice", []],
    ["pizza", []],
  ])("%s", (q, expected) => expect(names(q)).toEqual(expected));

  it("an empty search is the whole menu", () => expect(names("  ")).toHaveLength(6));

  it.each(["jolof", "jollfo", "jolluf", "jolllof"])("%s is one slip from jollof", (q) =>
    expect(searchDishes(menu, q)).toEqual({ found: [menu[0]], close: true }),
  );

  it("short words must match, so a slip can't find everything", () =>
    expect(searchDishes(menu, "agg")).toEqual({ found: [], close: false }));
});

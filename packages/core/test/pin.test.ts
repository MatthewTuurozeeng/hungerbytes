import { describe, expect, it } from "vitest";
import { cryptoRandomInt, formatPin, generatePin, isConfusingPin, normalizePin } from "../src";

/** A random source that returns the given numbers in order. */
const seq = (...ns: number[]) => {
  let i = 0;
  return () => ns[i++ % ns.length] ?? 0;
};

describe("generatePin", () => {
  it("makes a 5-digit PIN not starting with 0", () => {
    for (let i = 0; i < 500; i++) expect(generatePin(new Set())).toMatch(/^[1-9]\d{4}$/);
  });

  it("skips PINs already used today", () => {
    // 10000 + 38219 = 48219 (used), then 10000 + 38220 = 48220
    expect(generatePin(new Set(["48219"]), seq(38219, 38220))).toBe("48220");
  });

  it("skips confusing PINs such as 11111 and 12345", () => {
    // 11111, 12345, then 48219
    expect(generatePin(new Set(), seq(1111, 2345, 38219))).toBe("48219");
  });

  it("gives up rather than looping forever", () => {
    expect(() => generatePin(new Set(["48219"]), seq(38219))).toThrow("no_free_pin");
  });

  it("never repeats across a busy day", () => {
    const used = new Set<string>();
    for (let i = 0; i < 2000; i++) used.add(generatePin(used));
    expect(used.size).toBe(2000);
  });

  it("crypto source stays in range", () => {
    for (let i = 0; i < 1000; i++) {
      const n = cryptoRandomInt(90000);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(90000);
    }
  });
});

describe("isConfusingPin", () => {
  it.each([
    "00000",
    "11111",
    "99999",
    "12345",
    "56789",
    "98765",
    "43210",
    "04821",
    "4821",
    "abcde",
  ])("rejects %s", (p) => expect(isConfusingPin(p)).toBe(true));
  it.each(["48219", "48291", "10000", "13579"])("accepts %s", (p) =>
    expect(isConfusingPin(p)).toBe(false),
  );
});

describe("formatPin / normalizePin", () => {
  it("shows 48219 as 482 19", () => expect(formatPin("48219")).toBe("482 19"));
  it("reads what the counter typed", () => {
    expect(normalizePin("482 19")).toBe("48219");
    expect(normalizePin(" 48219 ")).toBe("48219");
    expect(normalizePin("4821")).toBeNull();
    expect(normalizePin("482191")).toBeNull();
    expect(normalizePin("48a19")).toBeNull();
  });
});

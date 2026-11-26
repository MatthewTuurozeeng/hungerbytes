import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, deadlineFor, isExpired, nextDeadline } from "../src";
import { at, order } from "./fixtures";

describe("deadlineFor", () => {
  it("not called: 45 min after confirming", () => {
    expect(deadlineFor(order({ confirmedAt: at("12:00") }), DEFAULT_SETTINGS)).toBe(at("12:45"));
  });

  it("confirmed 12:00, called 12:20 → expires 12:35, not 12:45", () => {
    expect(
      deadlineFor(order({ confirmedAt: at("12:00"), calledAt: at("12:20") }), DEFAULT_SETTINGS),
    ).toBe(at("12:35"));
  });

  it("called late: the 45-minute limit still wins", () => {
    expect(
      deadlineFor(order({ confirmedAt: at("12:00"), calledAt: at("12:40") }), DEFAULT_SETTINGS),
    ).toBe(at("12:45"));
  });

  it("follows the admin settings", () => {
    const s = { holdMinutes: 1, holdAfterCallMinutes: 1 };
    expect(deadlineFor(order({ confirmedAt: at("12:00") }), s)).toBe(at("12:01"));
  });
});

describe("isExpired", () => {
  const o = order({ confirmedAt: at("12:00"), calledAt: at("12:20"), status: "CALLED" });
  it("is not expired before the deadline", () =>
    expect(isExpired(o, DEFAULT_SETTINGS, at("12:34"))).toBe(false));
  it("is expired at the deadline", () =>
    expect(isExpired(o, DEFAULT_SETTINGS, at("12:35"))).toBe(true));
  it("a paid order never expires", () =>
    expect(isExpired({ ...o, status: "PAID" }, DEFAULT_SETTINGS, at("14:00"))).toBe(false));
});

describe("nextDeadline", () => {
  it("is the earliest deadline among open orders", () => {
    const orders = [
      order({ confirmedAt: at("12:00") }), // 12:45
      order({ confirmedAt: at("12:05"), calledAt: at("12:10"), status: "CALLED" }), // 12:25
      order({ confirmedAt: at("11:00"), status: "PAID" }), // ignored
    ];
    expect(nextDeadline(orders, DEFAULT_SETTINGS)).toBe(at("12:25"));
  });
  it("is null when nothing is open", () => expect(nextDeadline([], DEFAULT_SETTINGS)).toBeNull());
});

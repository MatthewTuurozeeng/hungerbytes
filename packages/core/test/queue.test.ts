import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  peopleAhead,
  queuePositions,
  serviceSeconds,
  startStatus,
  whoToCall,
} from "../src";
import type { OrderStatus } from "../src";

const q = (ticket: number, status: OrderStatus = "WAITING") => ({
  id: `t${ticket}`,
  ticket,
  status,
});
const secs = (...s: number[]) =>
  s.map((x) => new Date(Date.UTC(2026, 10, 26, 12, 0, x)).toISOString());

describe("startStatus", () => {
  it("12 ahead × 30 s = 6 min → WAITING", () => {
    expect(startStatus(12, 30, DEFAULT_SETTINGS)).toBe("WAITING");
  });
  it("9 ahead × 30 s = 4.5 min → CALLED", () => {
    expect(startStatus(9, 30, DEFAULT_SETTINGS)).toBe("CALLED");
  });
  it("exactly 5 min is still CALLED (queue starts when the wait is over 5 min)", () => {
    expect(startStatus(10, 30, DEFAULT_SETTINGS)).toBe("CALLED");
  });
});

describe("peopleAhead", () => {
  it("counts open orders with a lower ticket only", () => {
    const orders = [
      q(1, "PAID"),
      q(2, "CALLED"),
      q(3),
      q(4, "CANCELLED"),
      q(5, "EXPIRED"),
      q(6),
      q(7),
    ];
    expect(peopleAhead({ ticket: 6 }, orders)).toBe(2); // tickets 2 and 3
  });

  it("out-of-order arrivals: ticket 30 charged before 28 moves 31 up, 28 keeps its place", () => {
    const before = [q(28), q(29), q(30), q(31)];
    const after = [q(28), q(29), q(30, "PAID"), q(31)];
    expect(peopleAhead({ ticket: 28 }, after)).toBe(peopleAhead({ ticket: 28 }, before));
    expect(peopleAhead({ ticket: 31 }, after)).toBe(2);
  });
});

describe("serviceSeconds", () => {
  it("uses the default until 6 charges", () => {
    expect(serviceSeconds(secs(0, 20, 40, 60, 80), 30)).toBe(30);
  });

  it("averages the gaps once there are 6 charges", () => {
    expect(serviceSeconds(secs(0, 20, 40, 60, 80, 100), 30)).toBe(20);
  });

  it("ignores counter breaks over 3 minutes", () => {
    // gaps 20, 20, 400 (break), 20, 20
    expect(serviceSeconds(secs(0, 20, 40, 440, 460, 480), 30)).toBe(20);
  });

  it("uses only the last 10 charges, in time order", () => {
    const early = secs(0, 100, 200); // slow start, 100 s gaps
    const late = secs(300, 310, 320, 330, 340, 350, 360, 370, 380, 390); // 10 s gaps
    expect(serviceSeconds([...late.reverse(), ...early], 30)).toBe(10);
  });

  it("falls back to the default if every gap is a break", () => {
    expect(serviceSeconds(secs(0, 200, 400, 600, 800, 1000), 30)).toBe(30);
  });
});

describe("whoToCall", () => {
  it("calls WAITING orders with 3 or fewer ahead, once", () => {
    const orders = [q(1, "CALLED"), q(2, "CALLED"), q(3), q(4), q(5)];
    // ahead: t3 → 2, t4 → 3, t5 → 4
    expect(whoToCall(orders, DEFAULT_SETTINGS).map((o) => o.ticket)).toEqual([3, 4]);
  });

  it("does not call someone already CALLED", () => {
    expect(whoToCall([q(1, "CALLED")], DEFAULT_SETTINGS)).toEqual([]);
  });

  it("raising come-now from 3 to 5 calls the students at 4 and 5 ahead", () => {
    const orders = [q(1, "CALLED"), q(2, "CALLED"), q(3, "CALLED"), q(4), q(5), q(6), q(7)];
    expect(whoToCall(orders, { callAtPeopleLeft: 3 }).map((o) => o.ticket)).toEqual([4]);
    expect(whoToCall(orders, { callAtPeopleLeft: 5 }).map((o) => o.ticket)).toEqual([4, 5, 6]);
  });
});

describe("queuePositions", () => {
  it("gives every open order its ahead count and wait", () => {
    const pos = queuePositions([q(1, "PAID"), q(2, "CALLED"), q(3), q(4)], 30);
    expect(pos.get("t1")).toBeUndefined();
    expect(pos.get("t2")).toEqual({ ahead: 0, waitSec: 0 });
    expect(pos.get("t4")).toEqual({ ahead: 2, waitSec: 60 });
  });
});

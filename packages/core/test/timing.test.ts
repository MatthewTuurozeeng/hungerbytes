import { describe, expect, it } from "vitest";
import { timingCsv, timingRows, type TimingEntry, type TimingOrder } from "../src";

const T = (hms: string) => `2026-11-27T${hms}.000Z`;

const paid: TimingOrder = {
  id: "o1",
  ticket: 1,
  status: "PAID",
  paymentMethod: "meal_plan",
  confirmedAt: T("12:00:00"),
  calledAt: T("12:05:00"),
};
const walkup: TimingOrder = {
  id: "o2",
  ticket: 2,
  status: "PAID",
  paymentMethod: "cash",
  confirmedAt: T("12:10:00"),
  calledAt: null,
};
const expired: TimingOrder = {
  id: "o3",
  ticket: 3,
  status: "EXPIRED",
  paymentMethod: null,
  confirmedAt: T("12:11:00"),
  calledAt: null,
};

const log: TimingEntry[] = [
  { orderId: "o1", event: "printed", at: "2026-11-27T12:10:06.500Z" },
  { orderId: "o1", event: "pin_typed", at: T("12:10:00") },
  { orderId: "o1", event: "found", at: T("12:10:02") },
  { orderId: "o1", event: "charged", at: T("12:10:05") },
  { orderId: "o1", event: "reprinted", at: T("12:11:00") },
  { orderId: "o2", event: "charged", at: T("12:10:00") },
  { orderId: "o2", event: "printed", at: T("12:10:01") },
];

describe("timingRows", () => {
  it("one row per order in ticket order, each event at its first time", () => {
    const rows = timingRows([expired, walkup, paid], log);
    expect(rows.map((r) => r.ticket)).toEqual([1, 2, 3]);
    expect(rows[0]).toEqual({
      order: "o1",
      ticket: 1,
      status: "PAID",
      payment: "meal_plan",
      confirmed: T("12:00:00"),
      called: T("12:05:00"),
      pinTyped: T("12:10:00"),
      found: T("12:10:02"),
      charged: T("12:10:05"),
      printed: "2026-11-27T12:10:06.500Z",
      secondsAtCounter: 6.5,
    });
  });

  it("a walk-up is timed from the charge; an order never printed has no counter time", () => {
    const [, w, e] = timingRows([paid, walkup, expired], log);
    expect(w).toMatchObject({ pinTyped: "", found: "", secondsAtCounter: 1 });
    expect(e).toMatchObject({ status: "EXPIRED", payment: "", charged: "", secondsAtCounter: "" });
  });
});

describe("timingCsv", () => {
  it("has a header and one line per order", () => {
    const csv = timingCsv(timingRows([paid, expired], log));
    expect(csv.split("\r\n")).toEqual([
      "order,ticket,status,payment,confirmed,called,pin typed,found,charged,printed,seconds at counter",
      `o1,1,PAID,meal_plan,${T("12:00:00")},${T("12:05:00")},${T("12:10:00")},${T("12:10:02")},${T("12:10:05")},2026-11-27T12:10:06.500Z,6.5`,
      `o3,3,EXPIRED,,${T("12:11:00")},,,,,,`,
      "",
    ]);
  });

  it("quotes anything with a comma or quote", () => {
    const csv = timingCsv(timingRows([{ ...expired, id: 'a,"b"' }], []));
    expect(csv.split("\r\n")[1]).toMatch(/^"a,""b""",3,/);
  });
});

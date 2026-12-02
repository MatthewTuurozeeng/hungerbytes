import type { IsoTime, OrderStatus, PaymentMethod } from "./types";

/** What the counter logs for each order (README section 7, `timing_log`). */
export const TIMING_EVENTS = [
  "pin_typed",
  "found",
  "charged",
  "printed",
  "reprinted",
  /** The counter cancelled an unpaid order for the student (C2). */
  "cancelled",
  /** The counter refunded a paid order (C6). */
  "refunded",
] as const;
export type TimingEvent = (typeof TIMING_EVENTS)[number];

export interface TimingOrder {
  id: string;
  ticket: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod | null;
  confirmedAt: IsoTime;
  calledAt: IsoTime | null;
}

export interface TimingEntry {
  orderId: string;
  event: TimingEvent;
  at: IsoTime;
}

/** One row of the timing export (A1). Times are UTC ISO; Accra is UTC+0. */
export interface TimingRow {
  order: string;
  ticket: number;
  status: OrderStatus;
  payment: PaymentMethod | "";
  confirmed: IsoTime;
  called: IsoTime | "";
  pinTyped: IsoTime | "";
  found: IsoTime | "";
  charged: IsoTime | "";
  printed: IsoTime | "";
  /**
   * From the cashier's first touch (PIN typed, else found, else charged for a
   * walk-up) to the coupon printing. Blank if it never printed.
   */
  secondsAtCounter: number | "";
}

export const TIMING_COLUMNS: { key: keyof TimingRow; label: string }[] = [
  { key: "order", label: "order" },
  { key: "ticket", label: "ticket" },
  { key: "status", label: "status" },
  { key: "payment", label: "payment" },
  { key: "confirmed", label: "confirmed" },
  { key: "called", label: "called" },
  { key: "pinTyped", label: "pin typed" },
  { key: "found", label: "found" },
  { key: "charged", label: "charged" },
  { key: "printed", label: "printed" },
  { key: "secondsAtCounter", label: "seconds at counter" },
];

/**
 * One row per order, in ticket order. Each event is its first time (a reprint
 * doesn't move "printed"); orders the counter never touched still get a row.
 */
export function timingRows(orders: TimingOrder[], log: TimingEntry[]): TimingRow[] {
  const first = new Map<string, IsoTime>();
  for (const e of [...log].sort((a, b) => a.at.localeCompare(b.at))) {
    const key = `${e.orderId} ${e.event}`;
    if (!first.has(key)) first.set(key, e.at);
  }
  const at = (id: string, event: TimingEvent) => first.get(`${id} ${event}`) ?? "";

  return [...orders]
    .sort((a, b) => a.ticket - b.ticket)
    .map((o) => {
      const pinTyped = at(o.id, "pin_typed");
      const found = at(o.id, "found");
      const charged = at(o.id, "charged");
      const printed = at(o.id, "printed");
      const start = pinTyped || found || charged;
      return {
        order: o.id,
        ticket: o.ticket,
        status: o.status,
        payment: o.paymentMethod ?? "",
        confirmed: o.confirmedAt,
        called: o.calledAt ?? "",
        pinTyped,
        found,
        charged,
        printed,
        secondsAtCounter:
          start && printed ? Math.round((Date.parse(printed) - Date.parse(start)) / 100) / 10 : "",
      };
    });
}

/** The rows as CSV (RFC 4180, CRLF), with a header row. Opens in Excel and Sheets. */
export function timingCsv(rows: TimingRow[]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    TIMING_COLUMNS.map((c) => cell(c.label)).join(","),
    ...rows.map((r) => TIMING_COLUMNS.map((c) => cell(r[c.key])).join(",")),
  ];
  return lines.join("\r\n") + "\r\n";
}

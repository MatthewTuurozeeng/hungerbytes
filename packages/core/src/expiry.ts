import { isOpen } from "./order";
import type { IsoTime, Order, Settings } from "./types";

const MINUTE = 60_000;

/**
 * When an unpaid order expires: `holdMinutes` after confirming, or
 * `holdAfterCallMinutes` after the "come now" alert, whichever is earlier.
 */
export function deadlineFor(
  order: Pick<Order, "confirmedAt" | "calledAt">,
  settings: Pick<Settings, "holdMinutes" | "holdAfterCallMinutes">,
): IsoTime {
  const fromConfirm = Date.parse(order.confirmedAt) + settings.holdMinutes * MINUTE;
  const fromCall =
    order.calledAt === null
      ? Infinity
      : Date.parse(order.calledAt) + settings.holdAfterCallMinutes * MINUTE;
  return new Date(Math.min(fromConfirm, fromCall)).toISOString();
}

export function isExpired(
  order: Pick<Order, "status" | "confirmedAt" | "calledAt">,
  settings: Pick<Settings, "holdMinutes" | "holdAfterCallMinutes">,
  now: IsoTime,
): boolean {
  return isOpen(order.status) && Date.parse(now) >= Date.parse(deadlineFor(order, settings));
}

/** The earliest deadline among open orders, for the Durable Object's single alarm. */
export function nextDeadline(
  orders: readonly Pick<Order, "status" | "confirmedAt" | "calledAt">[],
  settings: Pick<Settings, "holdMinutes" | "holdAfterCallMinutes">,
): IsoTime | null {
  const times = orders
    .filter((o) => isOpen(o.status))
    .map((o) => Date.parse(deadlineFor(o, settings)));
  return times.length ? new Date(Math.min(...times)).toISOString() : null;
}

import { isOpen } from "./order";
import type { IsoTime, Order, OrderStatus, Settings } from "./types";

type Queued = Pick<Order, "id" | "ticket" | "status">;

/** Gaps longer than this are counter breaks, not service. */
export const MAX_SERVICE_GAP_SECONDS = 180;
/** Use the default service time until this many charges have happened today. */
export const MIN_CHARGES_FOR_MEASURE = 6;
/** Measure over the gaps between this many most recent charges. */
export const CHARGES_TO_AVERAGE = 10;

/** Open orders (WAITING or CALLED) with a lower ticket. */
export function peopleAhead(order: Pick<Order, "ticket">, orders: readonly Queued[]): number {
  return orders.filter((o) => isOpen(o.status) && o.ticket < order.ticket).length;
}

/**
 * Seconds per student at the counter: the average gap between the last 10 charges,
 * ignoring gaps over 3 minutes. Uses the default until 6 charges have happened today.
 */
export function serviceSeconds(chargeTimes: readonly IsoTime[], defaultSeconds: number): number {
  if (chargeTimes.length < MIN_CHARGES_FOR_MEASURE) return defaultSeconds;
  const recent = chargeTimes
    .map((t) => Date.parse(t))
    .sort((a, b) => a - b)
    .slice(-CHARGES_TO_AVERAGE);
  const gaps = recent
    .slice(1)
    .map((t, i) => (t - (recent[i] ?? t)) / 1000)
    .filter((g) => g <= MAX_SERVICE_GAP_SECONDS);
  if (gaps.length === 0) return defaultSeconds;
  return Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
}

export function estimatedWaitSeconds(ahead: number, serviceSec: number): number {
  return ahead * serviceSec;
}

/** At confirm: come now if the wait is short, otherwise join the virtual queue. */
export function startStatus(
  ahead: number,
  serviceSec: number,
  settings: Pick<Settings, "queueTriggerMinutes">,
): Extract<OrderStatus, "WAITING" | "CALLED"> {
  return estimatedWaitSeconds(ahead, serviceSec) <= settings.queueTriggerMinutes * 60
    ? "CALLED"
    : "WAITING";
}

/** WAITING orders that should get "come now": at most `callAtPeopleLeft` ahead. Lowest ticket first. */
export function whoToCall<T extends Queued>(
  orders: readonly T[],
  settings: Pick<Settings, "callAtPeopleLeft">,
): T[] {
  return orders
    .filter((o) => o.status === "WAITING" && peopleAhead(o, orders) <= settings.callAtPeopleLeft)
    .sort((a, b) => a.ticket - b.ticket);
}

/** Live position of every open order, for the `order` message to each student. */
export function queuePositions(
  orders: readonly Queued[],
  serviceSec: number,
): Map<string, { ahead: number; waitSec: number }> {
  const out = new Map<string, { ahead: number; waitSec: number }>();
  for (const o of orders) {
    if (!isOpen(o.status)) continue;
    const ahead = peopleAhead(o, orders);
    out.set(o.id, { ahead, waitSec: estimatedWaitSeconds(ahead, serviceSec) });
  }
  return out;
}

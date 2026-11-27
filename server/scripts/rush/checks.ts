/**
 * What the rush must prove (README F15), as pure checks over what it recorded.
 * Each looks only at the rush's own students, so a real order placed during
 * a demo (Ama's, in the showcase) doesn't upset them.
 */
import type { Live, OrderStatus } from "@hungerbytes/core";

export interface RushOrder {
  student: string;
  id: string;
  ticket: number;
  pin: string;
  items: string[];
  totalPesewas: number;
  /** As returned by the confirm. */
  startStatus: OrderStatus;
  ahead: number;
  waitSec: number;
  /** Status now, from the confirm and then the student's live messages. */
  status: OrderStatus;
  confirmedAt: number;
  cancelled: boolean;
  noShow: boolean;
}

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

type Stock = Extract<Live, { t: "stock" }>["items"];

/**
 * The virtual queue started when the wait first went over the trigger: every
 * order confirmed with a wait at or under it came straight away (CALLED), and
 * every one over it joined the queue (WAITING).
 */
export function queueStartedOnTime(orders: RushOrder[], triggerMinutes: number): Check {
  const limit = triggerMinutes * 60;
  const wrong = orders.filter((o) => (o.waitSec > limit ? "WAITING" : "CALLED") !== o.startStatus);
  const first = [...orders]
    .sort((a, b) => a.ticket - b.ticket)
    .find((o) => o.startStatus === "WAITING");
  return {
    name: "The queue started at the right time",
    ok: wrong.length === 0 && !!first,
    detail: !first
      ? "the wait never went over the trigger, so the queue never started"
      : wrong.length
        ? `wrong start for ticket ${wrong.map((o) => `#${o.ticket} (${o.startStatus}, wait ${o.waitSec}s)`).join(", ")}`
        : `ticket #${first.ticket}: ${first.ahead} ahead, wait ${fmtSec(first.waitSec)} > ${triggerMinutes} min`,
  };
}

/** Each student got "come now" at most once. */
export function nobodyCalledTwice(calls: Map<string, number>): Check {
  const twice = [...calls].filter(([, n]) => n > 1);
  const total = [...calls.values()].reduce((a, b) => a + b, 0);
  return {
    name: "Nobody was called twice",
    ok: twice.length === 0,
    detail: twice.length
      ? twice.map(([s, n]) => `${s} called ${n} times`).join(", ")
      : `${total} "come now" alerts, each to a different student`,
  };
}

/**
 * The no-show's order expired, and its portions came back: in the stock sent
 * with the expiry, each of its dishes has exactly its portions more than just before.
 */
export function noShowReleased(
  noShow: RushOrder,
  stockBefore: Stock | undefined,
  stockAfter: Stock | undefined,
): Check {
  if (noShow.status !== "EXPIRED") {
    return {
      name: "The no-show expired and its portions came back",
      ok: false,
      detail: `ticket #${noShow.ticket} is ${noShow.status}, not EXPIRED`,
    };
  }
  const wrong: string[] = [];
  for (const id of new Set(noShow.items)) {
    const n = noShow.items.filter((x) => x === id).length;
    const before = stockBefore?.find((s) => s.id === id)?.left;
    const after = stockAfter?.find((s) => s.id === id)?.left;
    if (before === undefined || after === undefined || after - before !== n) {
      wrong.push(`${id}: ${before} → ${after}, expected +${n}`);
    }
  }
  return {
    name: "The no-show expired and its portions came back",
    ok: wrong.length === 0,
    detail: wrong.length
      ? wrong.join(", ")
      : `ticket #${noShow.ticket} expired; ${noShow.items.join(", ")} back on the menu`,
  };
}

/** No dish's count went below 0 in any stock update anyone received. */
export function noStockBelowZero(stocks: Stock[]): Check {
  let lowest = Infinity;
  let where = "";
  for (const s of stocks) {
    for (const i of s) {
      if (i.left < lowest) {
        lowest = i.left;
        where = i.id;
      }
    }
  }
  return {
    name: "No item went below 0",
    ok: lowest >= 0,
    detail: `${stocks.length} stock updates; lowest count ${lowest} (${where})`,
  };
}

/**
 * Charged once each: the double press got "already paid", and every rush
 * student's balance went down by exactly their order (or not at all).
 */
export function noDoubleCharge(
  doublePress: { first: number; second: number } | null,
  balances: { student: string; start: number; end: number; expected: number }[],
): Check {
  const wrong = balances.filter((b) => b.end !== b.expected);
  const pressOk =
    !!doublePress && [doublePress.first, doublePress.second].sort().join(",") === "200,409";
  return {
    name: "No order was charged twice",
    ok: pressOk && wrong.length === 0,
    detail: !pressOk
      ? `double press answered ${doublePress ? `${doublePress.first} and ${doublePress.second}` : "nothing"}, expected 200 and 409`
      : wrong.length
        ? wrong.map((b) => `${b.student}: ${b.start} → ${b.end}, expected ${b.expected}`).join(", ")
        : `double press: one charge, one "already paid"; ${balances.length} balances exact`,
  };
}

export function fmtSec(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return m ? `${m} min ${r} s` : `${r} s`;
}

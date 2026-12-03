import {
  PAYMENT_METHODS,
  formatGhs,
  paidWith,
  paymentLabel,
  refundLines,
  type ChargeReceipt,
  type CounterHistory,
  type CounterHistoryOrder,
  type PaymentMethod,
  type RefundReceipt,
} from "@hungerbytes/core";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../../lib/api";
import { dayLabel, itemsSummary } from "../../lib/history";
import { useKeys } from "../../lib/keys";
import { clock } from "../../lib/time";
import { Button, Chip, CloseButton, StaffBar } from "../../ui";
import { printCoupon } from "./C3Paid";
import { Coupon } from "./Coupon";
import { couponOutput } from "./couponPdf";

const METHOD_LABEL: Record<PaymentMethod, string> = {
  meal_plan: "Meal Plan",
  cash: "Cash",
  momo: "MoMo",
};

const today = () => new Date().toISOString().slice(0, 10);

/** The coupon of a paid order, as C3 printed it. */
function receiptOf(o: CounterHistoryOrder): ChargeReceipt {
  return {
    orderId: o.id,
    ticket: o.ticket,
    studentId: o.student?.studentId ?? null,
    items: o.items,
    walkup: o.student === null,
    paymentMethod: o.paymentMethod!,
    totalPesewas: o.totalPesewas,
    mealPlanPesewas: o.mealPlanPesewas,
    differencePesewas: o.differencePesewas,
    differenceMethod: o.differenceMethod,
    newBalancePesewas: 0, // not on the coupon
    paidAt: o.paidAt!,
  };
}

/**
 * C6 · History (F6 on C1): the orders paid at the counter on a day, last paid
 * first, with how each was paid (Meal Plan, cash, MoMo, or the Meal Plan with
 * the difference in cash or MoMo) and who charged it, and the day's totals by
 * method. Filter by method, search by name, student ID or ticket; ↑ ↓ pick an
 * order, F5 reprints its coupon; Esc goes back to C1. A paid order of today can
 * be refunded when someone comes back to cancel it: the Meal Plan part goes
 * back on the Meal Plan, the counter hands back cash or MoMo, and the food goes
 * back on sale if it was never handed over.
 */
export function C6History({ onBack }: { onBack(): void }) {
  const [date, setDate] = useState(today);
  const [day, setDay] = useState<CounterHistory | null>(null);
  const [error, setError] = useState(false);
  const [method, setMethod] = useState<PaymentMethod | "all">("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [printed, setPrinted] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  /** The refund check is open for the selected order. */
  const [refunding, setRefunding] = useState(false);
  /** Was the food handed over? null until the cashier says. */
  const [handedOver, setHandedOver] = useState<boolean | null>(null);
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  /** What the last refund said to do: give back cash, MoMo, take the coupon. */
  const [refunded, setRefunded] = useState<{ title: string; lines: string[] } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const details = useRef<HTMLElement>(null);
  const list = useRef<HTMLElement>(null);
  /** On a phone the details are under the list: go to them when an order is picked. */
  useEffect(() => {
    if (selectedId && !window.matchMedia("(min-width: 1024px)").matches) {
      details.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [selectedId]);

  useEffect(() => {
    let live = true;
    api<CounterHistory>(`/counter/history?date=${date}`)
      .then((d) => {
        if (!live) return;
        setDay(d);
        setError(false);
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [date, reloads]);

  const text = search.trim().toLowerCase();
  const shown = (day?.date === date ? day.orders : []).filter(
    (o) =>
      (method === "all" || paidWith(o, method)) &&
      (!text ||
        o.student?.name.toLowerCase().includes(text) ||
        o.student?.studentId?.includes(text) ||
        String(o.ticket) === text.replace(/^#/, "") ||
        (!o.student && "walk-up".includes(text))),
  );
  const selected = shown.find((o) => o.id === selectedId) ?? null;
  const totals = day?.date === date ? day.totals : null;
  const pdf = couponOutput() === "pdf";

  const isToday = date === today();

  function pick(id: string | null) {
    setSelectedId(id);
    setPrinted(null);
    setRefunding(false);
    setHandedOver(null);
    setRefundError(null);
    setRefunded(null);
  }

  function move(by: number) {
    if (shown.length === 0) return;
    const at = shown.findIndex((o) => o.id === selectedId);
    const next = at === -1 ? 0 : Math.min(shown.length - 1, Math.max(0, at + by));
    pick(shown[next]!.id);
  }

  async function refund(o: CounterHistoryOrder) {
    if (refundBusy || handedOver === null) return;
    setRefundBusy(true);
    setRefundError(null);
    try {
      const r = await api<{ receipt: RefundReceipt }>(`/counter/orders/${o.id}/refund`, {
        method: "POST",
        body: JSON.stringify({ restock: !handedOver }),
      });
      setRefunding(false);
      setHandedOver(null);
      setRefunded({
        title: `Order #${o.ticket} refunded.`,
        lines: [
          ...refundLines(r.receipt),
          ...(r.receipt.restocked ? ["The food is back on sale."] : []),
          "Take back the coupon.",
        ],
      });
      setReloads((n) => n + 1);
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_refunded") {
        setRefunding(false);
        setReloads((n) => n + 1);
        setRefundError(`Order #${o.ticket} was already refunded. Nothing more was given back.`);
      } else if (e instanceof ApiError && e.code === "not_today") {
        setRefundError("Only today's orders can be refunded.");
      } else {
        setRefundError("The refund didn't go through. Nothing was given back. Try again.");
      }
    } finally {
      setRefundBusy(false);
    }
  }

  function reprint(o: CounterHistoryOrder) {
    const where = pdf ? `saved as coupon-${o.ticket}.pdf` : "sent to the printer";
    printCoupon(receiptOf(o), `Counter · ${o.servedBy ?? ""}`, "reprint")
      .then(() => setPrinted(`Coupon #${o.ticket} ${where}.`))
      .catch(() => setPrinted(`Coupon #${o.ticket} ${where} (not logged: connection problem).`));
  }

  useKeys((e) => {
    if (e.key === "Escape" && refunding) {
      e.preventDefault();
      if (!refundBusy) setRefunding(false);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onBack();
    } else if (
      (e.key === "ArrowDown" || e.key === "ArrowUp") &&
      // ↑ ↓ change the day in the date field; elsewhere they pick an order.
      !(e.target instanceof HTMLInputElement && e.target.type === "date")
    ) {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "F5") {
      e.preventDefault(); // never reload the page
      if (selected && selected.status !== "REFUNDED") reprint(selected);
    }
  });

  return (
    <main className="screen-desk">
      <StaffBar title="Counter · History">
        <Button variant="secondary" onClick={onBack}>
          Back to PIN (Esc)
        </Button>
      </StaffBar>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-caption font-semibold">
          Day
          <input
            type="date"
            value={date}
            max={today()}
            onChange={(e) => {
              if (!e.target.value) return;
              setDate(e.target.value);
              pick(null);
            }}
            className="h-11 rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body"
          />
        </label>
        <div role="group" aria-label="Paid with" className="flex gap-2">
          {(["all", ...PAYMENT_METHODS] as const).map((m) => (
            <button
              key={m}
              aria-pressed={method === m}
              onClick={() => setMethod(m)}
              className={`h-11 rounded-button border-[1.5px] px-4 text-body font-semibold focus-visible:outline-2 focus-visible:outline-info ${
                method === m ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
              }`}
            >
              {m === "all" ? "All" : METHOD_LABEL[m]}
            </button>
          ))}
        </div>
        <label className="flex flex-1 flex-col gap-1 text-caption font-semibold">
          Search
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, student ID or ticket"
            className="h-11 min-w-0 rounded-button sm:min-w-[220px] border-[1.5px] border-line-strong bg-surface px-3 text-body"
          />
        </label>
        <Button variant="secondary" onClick={() => setReloads((n) => n + 1)}>
          Refresh
        </Button>
      </div>

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          ["Orders paid", totals ? `${totals.orders} · ${formatGhs(totals.totalPesewas)}` : "…"],
          ["Meal Plan", totals ? formatGhs(totals.mealPlanPesewas) : "…"],
          ["Cash", totals ? formatGhs(totals.cashPesewas) : "…"],
          ["MoMo", totals ? formatGhs(totals.momoPesewas) : "…"],
          ["Refunded", totals ? `${totals.refunds} · ${formatGhs(totals.refundedPesewas)}` : "…"],
        ].map(([label, value]) => (
          <div key={label} className="card flex flex-col">
            <span className="text-caption text-muted">
              {label} · {dayLabel(date)}
            </span>
            <span className="font-display text-bar font-bold">{value}</span>
          </div>
        ))}
      </section>

      {error && (
        <p role="alert" className="text-body text-warn">
          Couldn't load the history.{" "}
          <button className="underline" onClick={() => setReloads((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}

      <div className="grid flex-1 grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_300px]">
        <section
          ref={list}
          aria-label="Paid orders"
          className="card scroll-mt-4 overflow-x-auto p-0"
        >
          {!day && !error ? (
            <p className="p-4 text-muted">Loading…</p>
          ) : shown.length === 0 ? (
            <p className="p-4 text-muted">
              {day?.orders.length
                ? "No orders match."
                : `No orders paid ${dayLabel(date).toLowerCase() === "today" ? "yet today" : `on ${dayLabel(date)}`}.`}
            </p>
          ) : (
            <table className="w-full text-left text-body">
              <thead className="text-caption text-muted">
                <tr className="border-b border-line">
                  <th className="px-3 py-2 font-semibold">Paid</th>
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">Student</th>
                  <th className="hidden px-3 py-2 font-semibold md:table-cell">Items</th>
                  <th className="px-3 py-2 text-right font-semibold">Total</th>
                  <th className="hidden px-3 py-2 font-semibold sm:table-cell">Paid with</th>
                  <th className="hidden px-3 py-2 font-semibold whitespace-nowrap lg:table-cell">
                    Served by
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => pick(o.id)}
                    className={`cursor-pointer border-b border-line last:border-0 ${
                      o.id === selectedId ? "bg-good-tint" : "hover:bg-app"
                    }`}
                  >
                    <td className="px-3 py-2 whitespace-nowrap">{o.paidAt && clock(o.paidAt)}</td>
                    <td className="px-3 py-2">
                      <button
                        className="-my-2 inline-flex min-h-11 min-w-11 items-center font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-info lg:min-h-0 lg:min-w-0"
                        aria-label={`Order #${o.ticket}`}
                        aria-current={o.id === selectedId ? "true" : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          pick(o.id);
                        }}
                      >
                        {o.ticket}
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      {o.student ? (
                        <>
                          {o.student.name}
                          <span className="block text-caption text-muted">
                            {o.student.studentId}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">Walk-up</span>
                      )}
                    </td>
                    <td className="hidden max-w-[260px] truncate px-3 py-2 md:table-cell">
                      {itemsSummary(o.items)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right whitespace-nowrap ${
                        o.status === "REFUNDED" ? "text-muted line-through" : ""
                      }`}
                    >
                      {formatGhs(o.totalPesewas)}
                    </td>
                    <td className="hidden px-3 py-2 sm:table-cell">
                      {paymentLabel(o)}
                      {o.status === "REFUNDED" && (
                        <span className="ml-2">
                          <Chip tone="info">Refunded</Chip>
                        </span>
                      )}
                    </td>
                    <td className="hidden px-3 py-2 lg:table-cell">{o.servedBy ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <aside
          ref={details}
          aria-label="Order details"
          className="card flex scroll-mt-4 flex-col gap-3 lg:sticky lg:top-4"
        >
          {selected ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-bar font-bold">Order #{selected.ticket}</h2>
                <CloseButton
                  label="Close order details"
                  onClick={() => {
                    pick(null);
                    // On a phone, back up to the list the order was picked from.
                    if (!window.matchMedia("(min-width: 1024px)").matches) {
                      list.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }
                  }}
                  className="-my-2 -mr-2"
                />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-caption">
                <dt className="text-muted">Ordered</dt>
                <dd>{clock(selected.confirmedAt)}</dd>
                <dt className="text-muted">Paid</dt>
                <dd>{selected.paidAt && clock(selected.paidAt)}</dd>
                <dt className="text-muted">Paid with</dt>
                <dd className="font-semibold">{paymentLabel(selected)}</dd>
                {selected.paymentMethod === "meal_plan" && (
                  <>
                    <dt className="text-muted">Meal Plan</dt>
                    <dd>{formatGhs(selected.mealPlanPesewas)}</dd>
                  </>
                )}
                {selected.differencePesewas > 0 && selected.differenceMethod && (
                  <>
                    <dt className="text-muted">{METHOD_LABEL[selected.differenceMethod]}</dt>
                    <dd>{formatGhs(selected.differencePesewas)}</dd>
                  </>
                )}
                <dt className="text-muted">Served by</dt>
                <dd>{selected.servedBy ?? "—"}</dd>
                {selected.refundedAt && (
                  <>
                    <dt className="text-muted">Refunded</dt>
                    <dd className="font-semibold">
                      {clock(selected.refundedAt)} · by {selected.refundedBy ?? "—"}
                    </dd>
                  </>
                )}
                <dt className="text-muted">Order ID</dt>
                <dd className="break-all">{selected.id}</dd>
              </dl>
              {refunded && (
                <div
                  role="status"
                  className="flex items-start gap-1 rounded-card border-[1.5px] border-good bg-good-tint p-3 text-caption"
                >
                  <div className="flex-1">
                    <p className="font-bold text-good">{refunded.title}</p>
                    <ul className="list-disc pl-4">
                      {refunded.lines.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  </div>
                  <CloseButton
                    label="Dismiss message"
                    onClick={() => setRefunded(null)}
                    className="-my-2 -mr-2"
                  />
                </div>
              )}
              {refundError && (
                <p role="alert" className="text-caption font-semibold text-warn">
                  {refundError}
                </p>
              )}
              {selected.status === "REFUNDED" ? (
                <p className="text-caption text-muted">
                  The coupon of a refunded order is no longer valid, so it can't be printed again.
                </p>
              ) : (
                <>
                  <div className="self-center">
                    <Coupon
                      receipt={receiptOf(selected)}
                      counter={`Counter · ${selected.servedBy ?? ""}`}
                    />
                  </div>
                  <Button variant="secondary" onClick={() => reprint(selected)}>
                    {pdf ? "Download coupon again (F5)" : "Reprint coupon (F5)"}
                  </Button>
                  {printed && (
                    <p role="status" className="text-caption text-good">
                      {printed}
                    </p>
                  )}
                  {isToday && !refunding && (
                    <Button
                      variant="danger"
                      onClick={() => {
                        setRefunding(true);
                        setRefunded(null);
                        setRefundError(null);
                      }}
                    >
                      Cancel and refund…
                    </Button>
                  )}
                  {refunding && (
                    <RefundCheck
                      order={selected}
                      handedOver={handedOver}
                      onHandedOver={setHandedOver}
                      busy={refundBusy}
                      onKeep={() => setRefunding(false)}
                      onRefund={() => refund(selected)}
                    />
                  )}
                </>
              )}
            </>
          ) : (
            <p className="text-caption text-muted">
              Pick an order (click it, or ↑ ↓) to see how it was paid, reprint its coupon or refund
              it.
            </p>
          )}
        </aside>
      </div>
    </main>
  );
}

/**
 * The check before a refund: what goes back and how, and whether the food was
 * handed over (it goes back on sale only if not). Nothing is preselected, so
 * the cashier has to answer; "Keep order" comes first and takes the focus.
 */
function RefundCheck({
  order,
  handedOver,
  onHandedOver,
  busy,
  onKeep,
  onRefund,
}: {
  order: CounterHistoryOrder;
  handedOver: boolean | null;
  onHandedOver(v: boolean): void;
  busy: boolean;
  onKeep(): void;
  onRefund(): void;
}) {
  const who = order.student ? order.student.name : "the walk-up customer";
  return (
    <section
      role="alertdialog"
      aria-labelledby="refund-title"
      aria-describedby="refund-body"
      className="flex flex-col gap-3 rounded-card border-[1.5px] border-warn bg-warn-tint p-3"
    >
      <p id="refund-title" className="text-body font-bold text-warn">
        Cancel order #{order.ticket} and refund {formatGhs(order.totalPesewas)} to {who}?
      </p>
      <ul id="refund-body" className="list-disc pl-4 text-caption">
        {refundLines(order).map((l) => (
          <li key={l}>{l}</li>
        ))}
        <li>Take back the coupon.</li>
      </ul>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-caption font-semibold">Was the food handed over?</legend>
        {[
          { v: false, label: "No: put it back on sale" },
          { v: true, label: "Yes: don't put it back on sale" },
        ].map(({ v, label }) => (
          <label key={label} className="flex min-h-11 items-center gap-2 text-caption">
            <input
              type="radio"
              name="handed-over"
              className="size-5"
              checked={handedOver === v}
              onChange={() => onHandedOver(v)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-2">
        <Button autoFocus variant="secondary" onClick={onKeep} disabled={busy}>
          Keep order (Esc)
        </Button>
        <Button
          variant="danger"
          onClick={onRefund}
          disabled={busy || handedOver === null}
          aria-busy={busy}
        >
          {busy ? "Refunding…" : `Yes, refund ${formatGhs(order.totalPesewas)}`}
        </Button>
      </div>
    </section>
  );
}

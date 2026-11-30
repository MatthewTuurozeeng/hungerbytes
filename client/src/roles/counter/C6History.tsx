import {
  PAYMENT_METHODS,
  formatGhs,
  paidWith,
  paymentLabel,
  type ChargeReceipt,
  type CounterHistory,
  type CounterHistoryOrder,
  type PaymentMethod,
} from "@hungerbytes/core";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { dayLabel, itemsSummary } from "../../lib/history";
import { useKeys } from "../../lib/keys";
import { clock } from "../../lib/time";
import { Button, StaffBar } from "../../ui";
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
 * order, F5 reprints its coupon; Esc goes back to C1.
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
  const searchRef = useRef<HTMLInputElement>(null);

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

  function move(by: number) {
    if (shown.length === 0) return;
    const at = shown.findIndex((o) => o.id === selectedId);
    const next = at === -1 ? 0 : Math.min(shown.length - 1, Math.max(0, at + by));
    setSelectedId(shown[next]!.id);
    setPrinted(null);
  }

  function reprint(o: CounterHistoryOrder) {
    const where = pdf ? `saved as coupon-${o.ticket}.pdf` : "sent to the printer";
    printCoupon(receiptOf(o), `Counter · ${o.servedBy ?? ""}`, "reprint")
      .then(() => setPrinted(`Coupon #${o.ticket} ${where}.`))
      .catch(() => setPrinted(`Coupon #${o.ticket} ${where} (not logged: connection problem).`));
  }

  useKeys((e) => {
    if (e.key === "Escape") {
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
      if (selected) reprint(selected);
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
              setSelectedId(null);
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
            className="h-11 min-w-[220px] rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body"
          />
        </label>
        <Button variant="secondary" onClick={() => setReloads((n) => n + 1)}>
          Refresh
        </Button>
      </div>

      <section aria-label="Totals" className="grid grid-cols-4 gap-3">
        {[
          ["Orders paid", totals ? `${totals.orders} · ${formatGhs(totals.totalPesewas)}` : "…"],
          ["Meal Plan", totals ? formatGhs(totals.mealPlanPesewas) : "…"],
          ["Cash", totals ? formatGhs(totals.cashPesewas) : "…"],
          ["MoMo", totals ? formatGhs(totals.momoPesewas) : "…"],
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

      <div className="grid flex-1 grid-cols-[1fr_300px] items-start gap-5">
        <section aria-label="Paid orders" className="card overflow-x-auto p-0">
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
                  <th className="px-3 py-2 font-semibold">Items</th>
                  <th className="px-3 py-2 text-right font-semibold">Total</th>
                  <th className="px-3 py-2 font-semibold">Paid with</th>
                  <th className="px-3 py-2 font-semibold whitespace-nowrap">Served by</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => {
                      setSelectedId(o.id);
                      setPrinted(null);
                    }}
                    className={`cursor-pointer border-b border-line last:border-0 ${
                      o.id === selectedId ? "bg-good-tint" : "hover:bg-app"
                    }`}
                  >
                    <td className="px-3 py-2 whitespace-nowrap">{o.paidAt && clock(o.paidAt)}</td>
                    <td className="px-3 py-2">
                      <button
                        className="font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-info"
                        aria-label={`Order #${o.ticket}`}
                        aria-current={o.id === selectedId ? "true" : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(o.id);
                          setPrinted(null);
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
                    <td className="max-w-[260px] truncate px-3 py-2">{itemsSummary(o.items)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {formatGhs(o.totalPesewas)}
                    </td>
                    <td className="px-3 py-2">{paymentLabel(o)}</td>
                    <td className="px-3 py-2">{o.servedBy ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <aside aria-label="Order details" className="card sticky top-4 flex flex-col gap-3">
          {selected ? (
            <>
              <h2 className="text-bar font-bold">Order #{selected.ticket}</h2>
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
                <dt className="text-muted">Order ID</dt>
                <dd className="break-all">{selected.id}</dd>
              </dl>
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
            </>
          ) : (
            <p className="text-caption text-muted">
              Pick an order (click it, or ↑ ↓) to see how it was paid and reprint its coupon.
            </p>
          )}
        </aside>
      </div>
    </main>
  );
}

import {
  TOP_UP_LABEL,
  formatGhs,
  formatPin,
  orderTotal,
  type ChargeReceipt,
  type CounterOrder,
} from "@hungerbytes/core";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../../lib/api";
import { useKeys } from "../../lib/keys";
import { clock } from "../../lib/time";
import { Button, Chip } from "../../ui";
import { maskedId, type FindError } from "./C1Find";

type Method = "meal_plan" | "cash" | "momo";
const METHODS: { method: Method; label: string; key: string }[] = [
  { method: "meal_plan", label: "Meal Plan", key: "p" },
  { method: "cash", label: "Cash", key: "c" },
  { method: "momo", label: "Mobile money", key: "m" },
];

/** Enter is ignored for this long after C2 opens, so the Enter that found it can't charge (fix 10). */
export const ENTER_GRACE_MS = 1000;

/**
 * The order was paid, expired or cancelled while the counter had it open: what
 * C1 says about it. null for any other error.
 */
export function goneError(e: unknown, pin: string): FindError | null {
  if (!(e instanceof ApiError)) return null;
  const shown = formatPin(pin);
  switch (e.code) {
    case "already_paid":
      return {
        title: `PIN ${shown} was already paid at ${clock(String(e.body.paidAt))}`,
        body: "Nothing more has been charged.",
      };
    case "expired":
      return {
        title: `Order expired at ${clock(String(e.body.expiredAt))}`,
        body: "The food was released and nothing was charged. The student can order again.",
      };
    case "cancelled":
    case "not_found":
      return {
        title: `PIN ${shown} was cancelled`,
        body: "The student cancelled this order. Nothing has been charged.",
      };
  }
  return null;
}

/**
 * C2 · Order check: student, balance (read just now), items and total. Enter
 * charges; Esc goes back; F4 edits the order (the student wants to add or
 * change something). The Meal Plan pays unless the student pays it all by cash
 * (C) or mobile money (M); P goes back to the Meal Plan. If the balance is too low (fix 13), every item has
 * Remove, and the difference can be paid by cash or MoMo: a student who ordered
 * past their balance chose which in the app, and C2 starts on it. Cancel order, after
 * a check, cancels it for a student who no longer wants it: nothing is charged.
 */
export function C2Check({
  order,
  onBack,
  onEdit,
  onPaid,
  onGone,
  onCancelled,
}: {
  order: CounterOrder;
  onBack(): void;
  /** F4 · Edit order: add or change items before charging. */
  onEdit(): void;
  onPaid(receipt: ChargeReceipt): void;
  /** The order was paid, expired or cancelled meanwhile: back to C1 with this error. */
  onGone(error: FindError): void;
  /** The counter cancelled it: back to C1, saying so. */
  onCancelled(notice: FindError): void;
}) {
  /** When C2 appeared; null until then, so an early Enter is ignored too. */
  const openedAt = useRef<number | null>(null);
  useEffect(() => {
    openedAt.current = Date.now();
  }, []);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [balance, setBalance] = useState(order.balancePesewas);
  const [removed, setRemoved] = useState<string[]>([]);
  const [payBy, setPayBy] = useState<Method>("meal_plan");
  /**
   * How the difference is paid when the Meal Plan pays but is short. Starts on
   * what the student chose when ordering past their balance, so it's one Enter.
   */
  const [method, setMethod] = useState<"cash" | "momo" | null>(order.topUpMethod ?? null);
  const [error, setError] = useState<string | null>(null);
  /** "Cancel this order?" is showing; Enter does not charge while it is. */
  const [cancelling, setCancelling] = useState(false);

  const kept = order.items.filter((i) => !removed.includes(i.itemId));
  const total = orderTotal(kept);
  const short = Math.max(0, total - balance);
  const topUp = payBy === "meal_plan" && short > 0;
  const canCharge = kept.length > 0 && (!topUp || method !== null);

  async function charge() {
    if (busyRef.current || !canCharge) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ receipt: ChargeReceipt }>(`/counter/orders/${order.id}/charge`, {
        method: "POST",
        body: JSON.stringify({
          removeItemIds: removed,
          ...(payBy !== "meal_plan" ? { payAll: payBy } : {}),
          ...(topUp && method ? { payDifference: method } : {}),
        }),
      });
      onPaid(r.receipt);
    } catch (e) {
      busyRef.current = false;
      setBusy(false);
      const gone = goneError(e, order.pin);
      if (gone) return onGone(gone);
      if (e instanceof ApiError && e.code === "balance_too_low") {
        setBalance(Number(e.body.balancePesewas));
        return setError("The balance changed since this screen opened. Check it below.");
      }
      setError("The charge didn't go through. Nothing has been charged. Press Enter to try again.");
    }
  }

  async function cancelOrder() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await api(`/counter/orders/${order.id}/cancel`, { method: "POST" });
      onCancelled({
        title: `Order #${order.ticket} cancelled`,
        body: "Nothing was charged. The food is back on sale and the student's phone says so.",
        tone: "good",
      });
    } catch (e) {
      busyRef.current = false;
      setBusy(false);
      setCancelling(false);
      const gone = goneError(e, order.pin);
      if (gone) return onGone(gone);
      setError("Couldn't cancel the order. Nothing has changed. Try again.");
    }
  }

  useKeys((e) => {
    if (cancelling) {
      // Only Esc (keep the order) here: Enter must not charge or cancel by accident.
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        setCancelling(false);
      } else if (e.key === "Enter") e.preventDefault();
      return;
    }
    if (e.key === "Escape" && !busyRef.current) {
      e.preventDefault();
      onBack();
    } else if (e.key === "F4" && !busyRef.current) {
      e.preventDefault();
      onEdit();
    } else if (e.key === "Enter") {
      // Don't let Enter also "click" a focused button: one charge per press.
      e.preventDefault();
      if (openedAt.current === null || Date.now() - openedAt.current < ENTER_GRACE_MS) return;
      void charge();
    } else if (!busyRef.current && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const picked = METHODS.find((m) => m.key === e.key.toLowerCase());
      if (picked) setPayBy(picked.method);
    }
  });

  const toggleRemoved = (id: string) =>
    setRemoved((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));

  return (
    <main className="screen-desk">
      <header className="bar">
        <h1 className="font-display text-bar font-bold">
          Order #{order.ticket} · PIN {formatPin(order.pin)}
        </h1>
        <Chip tone="good">Found ✓</Chip>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <section className="card" aria-label="Student">
          <p className="text-caption text-muted">Student</p>
          <p className="text-bar font-semibold">
            {order.student.name} · {maskedId(order.student.studentId)}
          </p>
        </section>
        <section className="card" aria-label="Meal Plan balance">
          <p className="text-caption text-muted">Meal Plan balance</p>
          {short === 0 ? (
            <p className="text-bar font-semibold text-good">{formatGhs(balance)} · enough ✓</p>
          ) : (
            <p className="text-bar font-semibold text-warn">
              {formatGhs(balance)} · {formatGhs(short)} short
            </p>
          )}
        </section>
      </div>

      <section className="card flex flex-col gap-2" aria-label="Items">
        {order.items.map((i) => {
          const isRemoved = removed.includes(i.itemId);
          return (
            <div key={i.itemId} className="flex min-h-8 items-center justify-between gap-3">
              <span className={isRemoved ? "text-muted line-through" : ""}>
                {i.name} ×{i.qty}
              </span>
              <span className="flex items-center gap-3">
                <span className={isRemoved ? "text-muted line-through" : ""}>
                  {formatGhs(i.qty * i.pricePesewas)}
                </span>
                {(short > 0 || isRemoved) && (
                  <Button
                    variant={isRemoved ? "secondary" : "danger"}
                    onClick={() => toggleRemoved(i.itemId)}
                    aria-label={isRemoved ? `Put ${i.name} back` : `Remove ${i.name}`}
                  >
                    {isRemoved ? "Undo" : "Remove"}
                  </Button>
                )}
              </span>
            </div>
          );
        })}
        <div className="flex justify-between font-bold">
          <span>Total</span>
          <span>{formatGhs(total)}</span>
        </div>
      </section>

      <section className="card flex flex-wrap items-center gap-3" aria-label="Payment">
        <p id="pay-by" className="text-caption text-muted">
          Pay with
        </p>
        <div role="radiogroup" aria-labelledby="pay-by" className="flex flex-wrap gap-2">
          {METHODS.map((m) => (
            <button
              key={m.method}
              role="radio"
              aria-checked={payBy === m.method}
              disabled={busy}
              onClick={() => setPayBy(m.method)}
              className={`min-h-11 rounded-button border-[1.5px] px-4 font-bold focus-visible:outline-2 focus-visible:outline-info ${
                payBy === m.method
                  ? "border-ink bg-ink text-on-dark"
                  : "border-line-strong bg-surface"
              }`}
            >
              {payBy === m.method ? "✓ " : ""}
              {m.label} ({m.key.toUpperCase()})
            </button>
          ))}
        </div>
      </section>

      {topUp && (
        // Planned by the student: news for the cashier, not a problem.
        <section
          role={order.topUpMethod ? "status" : "alert"}
          className={`flex flex-col gap-3 rounded-card border-[1.5px] p-4 ${
            order.topUpMethod ? "border-line-strong bg-surface" : "border-warn bg-warn-tint"
          }`}
        >
          {order.topUpMethod ? (
            <div>
              <p className="text-body font-semibold">
                Meal Plan {formatGhs(total - short)} + {TOP_UP_LABEL[order.topUpMethod]}{" "}
                {formatGhs(short)}
              </p>
              <p className="text-caption">
                The student ordered past their balance and chose to pay the rest by{" "}
                {order.topUpMethod === "cash" ? "cash" : "mobile money"}. Take {formatGhs(short)},
                then press Enter.
              </p>
            </div>
          ) : (
            <div>
              <p className="text-body font-semibold text-warn">Balance too low</p>
              <p className="text-caption">
                The student is {formatGhs(short)} short. Remove items, top up the difference by cash
                or mobile money, or pay the whole order that way above.
              </p>
            </div>
          )}
          <div className="flex gap-3" role="radiogroup" aria-label="Pay the difference by">
            {(["cash", "momo"] as const).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={method === m}
                onClick={() => setMethod(method === m ? null : m)}
                className={`min-h-11 rounded-button border-[1.5px] px-4 font-bold focus-visible:outline-2 focus-visible:outline-info ${
                  method === m ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
                }`}
              >
                {method === m ? "✓ " : ""}Pay {formatGhs(short)} by {m === "cash" ? "cash" : "MoMo"}
              </button>
            ))}
          </div>
        </section>
      )}

      {error && (
        <p role="alert" className="text-body font-semibold text-warn">
          {error}
        </p>
      )}
      <p className="text-caption text-muted">Check the name with the student before charging.</p>

      <div className="flex-1" />
      {cancelling ? (
        <section
          role="alertdialog"
          aria-labelledby="cancel-title"
          aria-describedby="cancel-body"
          className="flex flex-wrap items-center gap-3 rounded-card border-[1.5px] border-warn bg-warn-tint p-4"
        >
          <div className="flex-1">
            <p id="cancel-title" className="text-body font-semibold text-warn">
              Cancel order #{order.ticket} for {order.student.name}?
            </p>
            <p id="cancel-body" className="text-caption">
              Nothing has been charged. The food goes back on sale. This can't be undone.
            </p>
          </div>
          <Button
            autoFocus
            variant="secondary"
            onClick={() => setCancelling(false)}
            disabled={busy}
          >
            Keep order (Esc)
          </Button>
          <Button variant="danger" onClick={cancelOrder} disabled={busy} aria-busy={busy}>
            {busy ? "Cancelling…" : "Yes, cancel order"}
          </Button>
        </section>
      ) : (
        // On a phone the charge button comes first, full width; the others share the row below.
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={onBack}
            disabled={busy}
            className="flex-1 sm:flex-none"
          >
            Back (Esc)
          </Button>
          <Button
            variant="secondary"
            onClick={onEdit}
            disabled={busy}
            className="flex-1 sm:flex-none"
          >
            Edit order (F4)
          </Button>
          <Button
            variant="danger"
            onClick={() => setCancelling(true)}
            disabled={busy}
            className="flex-1 sm:flex-none"
          >
            Cancel order
          </Button>
          <Button
            className="order-first basis-full sm:order-none sm:basis-0 sm:flex-1"
            onClick={charge}
            disabled={!canCharge || busy}
            aria-busy={busy}
          >
            {busy
              ? "Charging…"
              : payBy !== "meal_plan"
                ? `Take ${formatGhs(total)} by ${payBy === "cash" ? "cash" : "mobile money"} and print coupon ↵`
                : topUp
                  ? `Charge ${formatGhs(total - short)} + ${formatGhs(short)} by ${method === "momo" ? "MoMo" : method === "cash" ? "cash" : "…"} ↵`
                  : `Charge ${formatGhs(total)} and print coupon ↵`}
          </Button>
        </div>
      )}
    </main>
  );
}

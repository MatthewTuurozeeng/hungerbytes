import { TOP_UP_LABEL, formatGhs, formatPin, splitPayment } from "@hungerbytes/core";
import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { clock, minutesUntil } from "../../lib/time";
import { Button, Chip, CloseButton } from "../../ui";
import { ASK_ALERT_KEY, ComeNowCard, TurnOnAlertSheet, useComeNowAlert } from "./ComeNowCard";
import { S5bCancelSheet } from "./S5bCancelSheet";
import { useStudent } from "./StudentContext";

/**
 * S5 · Order confirmed: the PIN, the items, "Charged to your Meal Plan at the
 * counter" (fix 9), or with a top-up, the Meal Plan part and the cash or MoMo
 * to bring, and how long the food is held. Edit (S6) and Cancel (S5b)
 * until the order is paid. While waiting, the queue card opens S7. × closes it
 * back to home: the order stays, and "View my order" there brings it back.
 * Straight after "Confirm order" (S4 leaves the order id in sessionStorage), a sheet asks to
 * turn on the come-now alert, unless it is on, blocked or unsupported here.
 */
export function S5Order() {
  const navigate = useNavigate();
  const { order, orderCancelled, offline, balance } = useStudent();
  const now = useNow();
  const [cancelling, setCancelling] = useState(false);
  const alert = useComeNowAlert();
  // Once, for the order just placed: the flag is dropped so a reload doesn't ask again.
  const [askFor, setAskFor] = useState(() => sessionStorage.getItem(ASK_ALERT_KEY));
  useEffect(() => {
    sessionStorage.removeItem(ASK_ALERT_KEY);
  }, []);

  if (order === undefined) {
    return (
      <main className="screen-phone">
        <p role="status" className="text-muted">
          Loading…
        </p>
      </main>
    );
  }
  if (order === null) return <Navigate to="/" replace />;

  const [first, rest] = formatPin(order.pin).split(" ");
  // Ordered past the balance: the Meal Plan pays what it can, the rest at the counter.
  const split = order.topUpMethod && balance !== null ? splitPayment(balance, order.items) : null;
  const topUp = split && split.topUp > 0 ? split : null;

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-display text-screen font-bold">Order confirmed</h1>
        <CloseButton
          label="Close, back to home. Your order stays."
          onClick={() => navigate("/")}
          className="-mr-2"
        />
      </header>
      <p className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted">
        Show this PIN at the Hallmark counter
        <Chip tone="good">Food held ✓</Chip>
      </p>
      {offline && (
        <p role="status" className="rounded-card bg-warn-tint p-3 text-body text-warn">
          <strong>No connection.</strong> This is your order as saved on this phone. The PIN still
          works at the counter; your place in the queue updates once HungerBytes can be reached.
        </p>
      )}

      <section className="card flex flex-col items-center gap-1 py-6" aria-label="Your order PIN">
        <p className="text-caption text-muted">Your order PIN</p>
        <p
          className="font-display text-pin font-bold"
          aria-label={`PIN ${order.pin.split("").join(" ")}`}
        >
          <span>{first}</span> <span>{rest}</span>
        </p>
      </section>

      <section className="card flex flex-col gap-2" aria-label="Items">
        {order.items.map((i) => (
          <div key={i.itemId} className="flex justify-between">
            <span>{i.name}</span>
            <span>×{i.qty}</span>
          </div>
        ))}
        {topUp && order.topUpMethod ? (
          <>
            <div className="flex justify-between gap-3 border-t border-line pt-2">
              <span>Charged to your Meal Plan at the counter</span>
              <span className="whitespace-nowrap">{formatGhs(topUp.mealPlan)}</span>
            </div>
            <div className="flex justify-between gap-3 font-bold">
              <span>Pay by {TOP_UP_LABEL[order.topUpMethod]} at the counter</span>
              <span className="whitespace-nowrap">{formatGhs(topUp.topUp)}</span>
            </div>
            <div className="flex justify-between gap-3 text-caption text-muted">
              <span>Total</span>
              <span className="whitespace-nowrap">{formatGhs(order.totalPesewas)}</span>
            </div>
          </>
        ) : (
          <div className="flex justify-between gap-3 font-bold">
            <span>Charged to your Meal Plan at the counter</span>
            <span className="whitespace-nowrap">{formatGhs(order.totalPesewas)}</span>
          </div>
        )}
      </section>

      {order.status === "CALLED" ? (
        <section className="card" aria-label="Queue" aria-live="polite">
          <p className="text-body font-semibold text-good">Come to the counter now</p>
        </section>
      ) : (
        <button
          onClick={() => navigate("/queue")}
          className="card flex items-center justify-between text-left focus-visible:outline-2 focus-visible:outline-info"
        >
          <span className="text-body font-semibold" aria-live="polite">
            {order.ahead} {order.ahead === 1 ? "person" : "people"} ahead · about{" "}
            {Math.max(1, Math.ceil(order.waitSec / 60))} min
          </span>
          <span className="font-semibold text-info">
            Queue <span aria-hidden="true">→</span>
          </span>
        </button>
      )}

      <p className="text-caption text-muted">
        Held until {clock(order.deadline)} ({minutesUntil(order.deadline, now)} min)
      </p>

      {order.status === "WAITING" && <ComeNowCard alert={alert} />}

      <div className="flex-1" />
      <Button variant="secondary" full onClick={() => navigate("/order/edit")}>
        Edit order
      </Button>
      <Button variant="tertiary" full onClick={() => setCancelling(true)}>
        Cancel order
      </Button>

      {askFor === order.id &&
        !cancelling &&
        order.status === "WAITING" &&
        (alert.state === "off" || alert.state === "ios-install") && (
          <TurnOnAlertSheet pin={order.pin} alert={alert} onClose={() => setAskFor(null)} />
        )}

      {cancelling && (
        <S5bCancelSheet
          pin={order.pin}
          onKeep={() => setCancelling(false)}
          onCancelled={orderCancelled}
        />
      )}
    </main>
  );
}

/** The time now, updated every 30 s, for "(45 min)". */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

import { formatGhs, type ChargeReceipt } from "@hungerbytes/core";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useKeys } from "../../lib/keys";
import { Button, Chip } from "../../ui";
import { ENTER_GRACE_MS } from "./C2Check";
import { Coupon } from "./Coupon";

/** Send the coupon to the printer and log it. */
function print(orderId: string, event: "printed" | "reprint") {
  window.print();
  return api(`/counter/orders/${orderId}/${event}`, { method: "POST" });
}

/**
 * C3 · Paid, coupon printed. Prints once on arrival. F5 reprints (and is kept
 * from reloading the page); Enter goes to the next order, after the same
 * one-second pause as C2 (fix 4).
 */
export function C3Paid({
  receipt,
  counter,
  onNext,
}: {
  receipt: ChargeReceipt;
  counter: string;
  onNext(): void;
}) {
  const printed = useRef(false);
  /** A second quick Enter from C2 must not skip past this screen. */
  const shownAt = useRef<number | null>(null);
  const [printer, setPrinter] = useState("Sending the coupon to the printer…");

  useEffect(() => {
    shownAt.current ??= Date.now();
    if (printed.current) return; // once, even under StrictMode
    printed.current = true;
    print(receipt.orderId, "printed")
      .then(() => setPrinter("Coupon sent to printer."))
      .catch(() => setPrinter("Coupon sent to printer (not logged: connection problem)."));
  }, [receipt.orderId]);

  function reprint() {
    print(receipt.orderId, "reprint")
      .then(() => setPrinter("Coupon sent to printer again."))
      .catch(() => setPrinter("Coupon sent again (not logged: connection problem)."));
  }

  useKeys((e) => {
    if (e.key === "F5") {
      e.preventDefault();
      reprint();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shownAt.current === null || Date.now() - shownAt.current < ENTER_GRACE_MS) return;
      onNext();
    }
  });

  const diff = receipt.differenceMethod;
  const walkup = receipt.paymentMethod !== "meal_plan";
  return (
    <main className="screen-desk">
      <header className="bar">
        <h1 className="font-display text-bar font-bold">Order #{receipt.ticket}</h1>
        <Chip tone="good">Paid ✓</Chip>
      </header>

      <div className="flex items-start justify-between gap-6">
        <div className="flex flex-col gap-3">
          <p className="font-display text-number font-bold text-good" role="status">
            {walkup
              ? `Paid ${formatGhs(receipt.totalPesewas)} by ${receipt.paymentMethod === "cash" ? "cash" : "mobile money"}`
              : `Meal Plan charged ${formatGhs(receipt.mealPlanPesewas)}`}
          </p>
          {diff && (
            <p className="text-bar font-semibold">
              + {formatGhs(receipt.differencePesewas)} paid by {diff === "cash" ? "cash" : "MoMo"}
            </p>
          )}
          <p className="text-body text-muted">
            {walkup ? "Walk-up" : `New balance: ${formatGhs(receipt.newBalancePesewas)}`} ·{" "}
            {printer}
          </p>
          <p className="text-caption text-muted">
            If the coupon didn't come out, check the printer and press F5 to reprint.
          </p>
          <div className="flex gap-3">
            <Button onClick={onNext}>Next order ↵</Button>
            <Button variant="secondary" onClick={reprint}>
              Reprint coupon (F5)
            </Button>
          </div>
        </div>
        <Coupon receipt={receipt} counter={counter} />
      </div>
    </main>
  );
}

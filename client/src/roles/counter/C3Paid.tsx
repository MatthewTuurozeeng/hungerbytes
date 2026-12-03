import { formatGhs, type ChargeReceipt } from "@hungerbytes/core";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useKeys } from "../../lib/keys";
import { Button, Chip, CloseButton } from "../../ui";
import { ENTER_GRACE_MS } from "./C2Check";
import { Coupon } from "./Coupon";
import { couponOutput, downloadCouponPdf } from "./couponPdf";

/**
 * Send the coupon to the printer, or download it as a PDF when this counter
 * is set to PDF (the demo), and log it either way.
 */
export function printCoupon(receipt: ChargeReceipt, counter: string, event: "printed" | "reprint") {
  if (couponOutput() === "pdf") downloadCouponPdf(receipt, counter);
  else window.print();
  return api(`/counter/orders/${receipt.orderId}/${event}`, { method: "POST" });
}

/**
 * C3 · Paid, coupon printed. Prints once on arrival. F5 reprints (and is kept
 * from reloading the page); Enter goes to the next order, after the same
 * one-second pause as C2 (fix 4). × closes it, the same as Next order.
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
  const pdf = couponOutput() === "pdf";
  const where = pdf ? `saved as coupon-${receipt.ticket}.pdf` : "sent to printer";
  const [printer, setPrinter] = useState(
    pdf ? "Saving the coupon as a PDF…" : "Sending the coupon to the printer…",
  );

  useEffect(() => {
    shownAt.current ??= Date.now();
    if (printed.current) return; // once, even under StrictMode
    printed.current = true;
    printCoupon(receipt, counter, "printed")
      .then(() => setPrinter(`Coupon ${where}.`))
      .catch(() => setPrinter(`Coupon ${where} (not logged: connection problem).`));
  }, [receipt, counter, where]);

  function reprint() {
    printCoupon(receipt, counter, "reprint")
      .then(() => setPrinter(`Coupon ${where} again.`))
      .catch(() => setPrinter(`Coupon ${where} again (not logged: connection problem).`));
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
  const paidAll = receipt.paymentMethod !== "meal_plan";
  return (
    <main className="screen-desk">
      <header className="bar">
        <h1 className="font-display text-bar font-bold">Order #{receipt.ticket}</h1>
        <span className="flex items-center gap-3">
          <Chip tone="good">Paid ✓</Chip>
          <CloseButton label="Close, next order (Enter)" onClick={onNext} className="-my-2" />
        </span>
      </header>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-col gap-3">
          <p className="font-display text-number font-bold text-good" role="status">
            {paidAll
              ? `Paid ${formatGhs(receipt.totalPesewas)} by ${receipt.paymentMethod === "cash" ? "cash" : "mobile money"}`
              : `Meal Plan charged ${formatGhs(receipt.mealPlanPesewas)}`}
          </p>
          {diff && (
            <p className="text-bar font-semibold">
              + {formatGhs(receipt.differencePesewas)} top-up paid by{" "}
              {diff === "cash" ? "cash" : "MoMo"}
            </p>
          )}
          <p className="text-body text-muted">
            {receipt.walkup
              ? "Walk-up"
              : `${paidAll ? "Meal Plan balance unchanged" : "New balance"}: ${formatGhs(receipt.newBalancePesewas)}`}{" "}
            · {printer}
          </p>
          <p className="text-caption text-muted">
            {pdf
              ? "Demo: no printer is used. Press F5 to download the coupon again."
              : "If the coupon didn't come out, check the printer and press F5 to reprint."}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:flex">
            <Button onClick={onNext}>Next order ↵</Button>
            <Button variant="secondary" onClick={reprint}>
              {pdf ? "Download coupon again (F5)" : "Reprint coupon (F5)"}
            </Button>
          </div>
        </div>
        <div className="self-center lg:self-start">
          <Coupon receipt={receipt} counter={counter} />
        </div>
      </div>
    </main>
  );
}

import { formatGhs, type ChargeReceipt } from "@hungerbytes/core";
import { clock } from "../../lib/time";

/**
 * The Hallmark coupon. Shown as a preview on C3 and printed on the 80 mm
 * receipt printer: when printing, only `.print-coupon` is visible (theme.css).
 * A walk-up coupon (F12) says so, with how it was paid: "Walk-up · Cash".
 * It carries the order ID, and the student's ID for a Meal Plan order.
 */
export function Coupon({ receipt, counter }: { receipt: ChargeReceipt; counter: string }) {
  const walkup = receipt.paymentMethod !== "meal_plan";
  return (
    <div
      className="print-coupon w-[260px] rounded-[10px] border-2 border-dashed border-line bg-surface p-5"
      aria-label="Coupon preview"
    >
      <p className="font-display text-bar font-bold tracking-wide">HALLMARK COUPON</p>
      <p className="text-caption text-muted">
        #{receipt.ticket} · {clock(receipt.paidAt)} · {counter}
      </p>
      <p className="text-caption break-all">Order ID {receipt.orderId}</p>
      {receipt.studentId && (
        <p className="text-caption font-semibold">Student ID {receipt.studentId}</p>
      )}
      {walkup && (
        <p className="mt-1 text-body font-bold">
          Walk-up · {receipt.paymentMethod === "cash" ? "Cash" : "Mobile money"}
        </p>
      )}
      <ul className="mt-1">
        {receipt.items.map((i) => (
          <li key={i.itemId} className="text-body">
            {i.name} ×{i.qty}
          </li>
        ))}
      </ul>
      {walkup ? (
        <p className="text-caption font-semibold">Paid {formatGhs(receipt.totalPesewas)}</p>
      ) : (
        <p className="text-caption text-muted">1 portion per item</p>
      )}
      {receipt.differenceMethod && (
        <p className="mt-1 text-caption font-semibold">
          + {receipt.differenceMethod === "cash" ? "Cash" : "MoMo"} paid
        </p>
      )}
    </div>
  );
}

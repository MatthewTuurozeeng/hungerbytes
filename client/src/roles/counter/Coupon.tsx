import type { ChargeReceipt } from "@hungerbytes/core";
import { clock } from "../../lib/time";

/**
 * The Hallmark coupon. Shown as a preview on C3 and printed on the 80 mm
 * receipt printer: when printing, only `.print-coupon` is visible (theme.css).
 */
export function Coupon({ receipt, counter }: { receipt: ChargeReceipt; counter: string }) {
  return (
    <div
      className="print-coupon w-[260px] rounded-[10px] border-2 border-dashed border-line bg-surface p-5"
      aria-label="Coupon preview"
    >
      <p className="font-display text-bar font-bold tracking-wide">HALLMARK COUPON</p>
      <p className="text-caption text-muted">
        #{receipt.ticket} · {clock(receipt.paidAt)} · {counter}
      </p>
      <ul className="mt-1">
        {receipt.items.map((i) => (
          <li key={i.itemId} className="text-body">
            {i.name} ×1
          </li>
        ))}
      </ul>
      <p className="text-caption text-muted">1 portion per item</p>
      {receipt.differenceMethod && (
        <p className="mt-1 text-caption font-semibold">
          + {receipt.differenceMethod === "cash" ? "Cash" : "MoMo"} paid
        </p>
      )}
    </div>
  );
}

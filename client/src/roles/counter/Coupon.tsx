import { formatGhs, paymentLines, type ChargeReceipt } from "@hungerbytes/core";
import { useEffect, useRef } from "react";
import { clock } from "../../lib/time";

/** 1500 → "15.00", for the Amount column, whose heading already says GH₵. */
export const amount = (pesewas: number) => formatGhs(pesewas).replace("GH₵ ", "");

const PX_PER_MM = 96 / 25.4;
const PAPER_MM = 80;
const MARGIN_MM = 4;

/**
 * Print on a page just tall enough for the coupon. CSS can't size a page to its
 * content, so measure the coupon when printing starts. Never shorter than it is
 * wide: browsers treat that as landscape and may turn the coupon sideways.
 */
function useFittedPage() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const style = document.createElement("style");
    const fit = () => {
      const content = (ref.current?.offsetHeight ?? 0) / PX_PER_MM;
      const height = Math.max(PAPER_MM + 1, Math.ceil(content) + MARGIN_MM * 2 + 1);
      style.textContent = `@page { size: ${PAPER_MM}mm ${height}mm; margin: ${MARGIN_MM}mm; }`;
      document.head.append(style);
    };
    const clear = () => style.remove();
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", clear);
      clear();
    };
  }, []);
  return ref;
}

/**
 * The Hallmark coupon. Shown as a preview on C3 and printed on the 80 mm
 * receipt printer: when printing, only `.print-coupon` is shown (theme.css).
 * Everything is centred, with the items in a table.
 * A walk-up coupon (F12) says so, with how it was paid: "Walk-up · Cash". Under
 * the table every coupon says how it was paid, and how much a top-up was.
 * It carries the order ID, and the student's ID for a Meal Plan order.
 */
export function Coupon({ receipt, counter }: { receipt: ChargeReceipt; counter: string }) {
  const ref = useFittedPage();
  const [payment, ...parts] = paymentLines(receipt);
  const cell = "border border-line-strong px-1.5 py-1";
  return (
    <div
      className="w-fit rounded-[10px] border-2 border-dashed border-line bg-surface p-2"
      aria-label="Coupon preview"
    >
      <div ref={ref} className="print-coupon w-[72mm] text-center">
        <p className="font-display text-bar font-bold tracking-wide">HALLMARK COUPON</p>
        <p className="text-caption text-muted">
          #{receipt.ticket} · {clock(receipt.paidAt)} · {counter}
        </p>
        <p className="text-[11px] break-all">Order ID {receipt.orderId}</p>
        {receipt.studentId && (
          <p className="text-caption font-semibold">Student ID {receipt.studentId}</p>
        )}
        {receipt.walkup && (
          <p className="mt-1 text-body font-bold">
            Walk-up · {receipt.paymentMethod === "cash" ? "Cash" : "Mobile money"}
          </p>
        )}
        <table className="mx-auto mt-2 border-collapse text-caption">
          <thead>
            <tr>
              <th scope="col" className={cell}>
                Item
              </th>
              <th scope="col" className={cell}>
                Qty
              </th>
              <th scope="col" className={cell}>
                Amount (GH₵)
              </th>
            </tr>
          </thead>
          <tbody>
            {receipt.items.map((i) => (
              <tr key={i.itemId}>
                <td className={cell}>{i.name}</td>
                <td className={cell}>{i.qty}</td>
                <td className={cell}>{amount(i.pricePesewas * i.qty)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-bold">
              <td colSpan={2} className={cell}>
                Total
              </td>
              <td className={cell}>{amount(receipt.totalPesewas)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="mt-2 text-caption font-bold">{payment}</p>
        {parts.map((line) => (
          <p key={line} className="text-caption">
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

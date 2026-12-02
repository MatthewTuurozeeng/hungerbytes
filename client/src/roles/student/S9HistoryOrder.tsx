import { formatGhs, paymentLabel, type HistoryOrder } from "@hungerbytes/core";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ApiError, api } from "../../lib/api";
import { dayLabel, isOpen, statusLabel } from "../../lib/history";
import { clock } from "../../lib/time";
import { BackLink, Button, Chip } from "../../ui";

/**
 * S9 · One past order: when it was placed and paid (or cancelled, or expired),
 * each item with its portions and price, the total, and how it was paid: the
 * Meal Plan, and any difference paid in cash or MoMo at the counter.
 */
export function S9HistoryOrder() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState<HistoryOrder | null>(null);
  const [error, setError] = useState<"not_found" | "failed" | null>(null);

  useEffect(() => {
    let live = true;
    api<{ order: HistoryOrder }>(`/orders/history/${encodeURIComponent(id ?? "")}`)
      .then((r) => live && setOrder(r.order))
      .catch(
        (e) => live && setError(e instanceof ApiError && e.status === 404 ? "not_found" : "failed"),
      );
    return () => {
      live = false;
    };
  }, [id]);

  const status = order && statusLabel(order.status);
  return (
    <main className="screen-phone">
      <header className="flex items-center gap-2">
        <BackLink to="/history" />
        <h1 className="font-display text-screen font-bold">
          {order ? `Order #${order.ticket}` : "Order"}
        </h1>
      </header>

      {error && (
        <p role="alert" className="card text-body">
          {error === "not_found"
            ? "This order isn't in your history."
            : "Couldn't load this order. Check the connection and try again."}
        </p>
      )}
      {!order && !error && (
        <p role="status" className="text-muted">
          Loading…
        </p>
      )}

      {order && status && (
        <>
          <section className="card flex flex-col gap-1" aria-label="When">
            <p className="flex items-center justify-between gap-2">
              <span className="text-body font-semibold">
                {dayLabel(order.date)} · #{order.ticket}
              </span>
              <Chip tone={status.tone}>{status.text}</Chip>
            </p>
            <p className="text-caption text-muted">Ordered at {clock(order.confirmedAt)}</p>
            {order.paidAt && (
              <p className="text-caption text-muted">
                Paid at the counter at {clock(order.paidAt)}
              </p>
            )}
            {order.refundedAt && (
              <p className="text-caption text-muted">
                Cancelled at the counter and refunded at {clock(order.refundedAt)}
              </p>
            )}
            {order.cancelledAt && (
              <p className="text-caption text-muted">
                Cancelled at {clock(order.cancelledAt)} · nothing was charged
              </p>
            )}
            {order.expiredAt && (
              <p className="text-caption text-muted">
                Expired at {clock(order.expiredAt)} · nothing was charged
              </p>
            )}
          </section>

          <section className="card flex flex-col gap-2" aria-label="Items">
            <ul className="flex flex-col gap-1">
              {order.items.map((i) => (
                <li key={i.itemId} className="flex justify-between gap-3 text-body">
                  <span>
                    {i.name} ×{i.qty}
                  </span>
                  <span className="whitespace-nowrap">{formatGhs(i.qty * i.pricePesewas)}</span>
                </li>
              ))}
            </ul>
            <p className="flex justify-between border-t border-line pt-2 text-body font-bold">
              <span>Total</span>
              <span>{formatGhs(order.totalPesewas)}</span>
            </p>
          </section>

          <section className="card flex flex-col gap-1" aria-label="Payment">
            <p className="text-caption text-muted">Paid with</p>
            {order.paymentMethod ? (
              <>
                <p className="text-body font-semibold">{paymentLabel(order)}</p>
                {order.differencePesewas > 0 && (
                  <p className="text-caption text-muted">
                    {formatGhs(order.mealPlanPesewas)} from your Meal Plan,{" "}
                    {formatGhs(order.differencePesewas)} by{" "}
                    {order.differenceMethod === "cash" ? "cash" : "MoMo"} at the counter
                  </p>
                )}
                {order.refundedAt && (
                  <p className="text-caption font-semibold">
                    Refunded:{" "}
                    {order.paymentMethod === "meal_plan"
                      ? `${formatGhs(order.mealPlanPesewas)} back on your Meal Plan${
                          order.differencePesewas > 0
                            ? `, ${formatGhs(order.differencePesewas)} given back by ${order.differenceMethod === "cash" ? "cash" : "MoMo"}`
                            : ""
                        }`
                      : `${formatGhs(order.totalPesewas)} given back by ${order.paymentMethod === "cash" ? "cash" : "MoMo"}`}
                  </p>
                )}
              </>
            ) : (
              <p className="text-body">Not charged</p>
            )}
          </section>

          {isOpen(order) && (
            <Button full onClick={() => navigate("/order")}>
              View my order
            </Button>
          )}
        </>
      )}
    </main>
  );
}

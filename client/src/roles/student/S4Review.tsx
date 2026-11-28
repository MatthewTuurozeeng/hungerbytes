import {
  canAfford,
  canAffordItems,
  cartTotal,
  formatGhs,
  isAvailable,
  leftLabel,
  remaining,
  type CurrentOrder,
} from "@hungerbytes/core";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { ApiError, api } from "../../lib/api";
import { useMenuToday } from "../../lib/menu";
import { BackLink, Button, Chip } from "../../ui";
import { FoodImage } from "../../ui/food/FoodImage";
import { cartLines } from "./S3Menu";
import { useStudent } from "./StudentContext";

/**
 * S4 · Review. Items with their portions, total, balance after, Back keeping
 * the cart (fix 1). If fewer portions are left than wanted, it says so.
 * Hallmark checks balance and stock again on Confirm; if the last portion went
 * to someone else, the cart is kept and the student is told which dish.
 */
export function S4Review() {
  const navigate = useNavigate();
  const { cart, qtyOf, setQty, toggle, remove, clearCart, balance, order, setOrder } = useStudent();
  const { menu } = useMenuToday();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (order) return <Navigate to="/order" replace />;
  if (cart.length === 0) return <Navigate to="/menu" replace />;

  const items = cartLines(cart, menu?.items ?? []);
  const soldOut = items.filter((i) => !isAvailable(i));
  /** Still on sale, but fewer left than the student wants. */
  const short = items.filter((i) => isAvailable(i) && i.qty > i.left);
  const affordable = balance !== null && canAffordItems(balance, items);
  const canConfirm =
    !!menu && items.length > 0 && soldOut.length === 0 && short.length === 0 && affordable && !busy;
  const takeout = menu ? menu.items.filter((i) => i.category === "takeout") : [];

  async function confirm() {
    if (!canConfirm) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ order: CurrentOrder }>("/orders", {
        method: "POST",
        body: JSON.stringify({ items: items.map((i) => ({ itemId: i.id, qty: i.qty })) }),
      });
      setOrder(r.order);
      clearCart();
      navigate("/order", { replace: true });
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.code === "has_open_order") {
        // Confirmed in another tab: show that order.
        const r = await api<{ order: CurrentOrder }>("/orders/current").catch(() => null);
        if (r) {
          setOrder(r.order);
          navigate("/order", { replace: true });
          return;
        }
      }
      setError(messageFor(e, menu?.items ?? []));
    }
  }

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BackLink to="/menu" />
          <h1 className="font-display text-screen font-bold">Your order</h1>
        </div>
        {balance !== null && (
          <Chip tone={affordable ? "good" : "warn"}>{leftLabel(balance, items)}</Chip>
        )}
      </header>

      <section className="card flex flex-col gap-2" aria-label="Items">
        {!menu && <p className="text-muted">Loading…</p>}
        {items.map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-3">
              <FoodImage
                id={i.id}
                name={i.name}
                category={i.category}
                imageUrl={i.imageUrl}
                className={`size-10 ${isAvailable(i) ? "" : "opacity-50 grayscale"}`}
              />
              <span className={`truncate ${isAvailable(i) ? "" : "text-muted line-through"}`}>
                {i.name} ×{i.qty}
              </span>
            </span>
            {isAvailable(i) ? (
              <span>{formatGhs(i.qty * i.pricePesewas)}</span>
            ) : (
              <span className="flex items-center gap-2">
                <span className="text-caption font-semibold text-warn">Sold out</span>
                <Button
                  variant="danger"
                  onClick={() => {
                    remove(i.id);
                    setError(null);
                  }}
                >
                  Remove
                </Button>
              </span>
            )}
          </div>
        ))}
        <div className="flex justify-between font-bold">
          <span>Total</span>
          <span>{formatGhs(cartTotal(items))}</span>
        </div>
      </section>

      {takeout.length > 0 && (
        <section className="card flex flex-col gap-2" aria-labelledby="takeout-title">
          <h2 id="takeout-title" className="text-body font-semibold">
            Taking it away?
          </h2>
          <div className="flex flex-wrap gap-2">
            {takeout.map((t) => {
              const n = qtyOf(t.id);
              const added = n > 0;
              const can =
                added || (isAvailable(t) && balance !== null && canAfford(balance, items, t));
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={added}
                  disabled={!can}
                  onClick={() => {
                    toggle(t.id);
                    setError(null);
                  }}
                  className={`flex min-h-11 items-center gap-2 rounded-button border-[1.5px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-info disabled:opacity-50 ${
                    added ? "border-good bg-good-tint text-good" : "border-line-strong bg-surface"
                  }`}
                >
                  <FoodImage
                    id={t.id}
                    name={t.name}
                    category={t.category}
                    imageUrl={t.imageUrl}
                    className="size-7 rounded-[8px]"
                  />
                  {added ? `✓ ${t.name}${n > 1 ? ` ×${n}` : ""}` : `+ ${t.name}`}
                  <span className="font-normal">{formatGhs(t.pricePesewas)}</span>
                </button>
              );
            })}
          </div>
          <p className="text-caption text-muted">Tap again to take it off.</p>
        </section>
      )}

      <section className="card flex flex-col gap-2" aria-label="Balance">
        <div className="flex justify-between">
          <span>Meal Plan balance</span>
          <span>{balance === null ? "…" : formatGhs(balance)}</span>
        </div>
        <div className="flex justify-between">
          <span>After this order</span>
          <span>{balance === null ? "…" : formatGhs(remaining(balance, items))}</span>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-card border-[1.5px] border-warn bg-warn-tint p-4">
          <p className="text-body font-semibold text-warn">{error}</p>
        </div>
      )}
      {!error && soldOut.length > 0 && (
        <div role="alert" className="rounded-card border-[1.5px] border-warn bg-warn-tint p-4">
          <p className="text-body font-semibold text-warn">
            {soldOut.map((i) => i.name).join(" and ")} just sold out
          </p>
          <p className="text-caption">
            Remove it to confirm the rest, or go back to pick another dish.
          </p>
        </div>
      )}
      {!error && soldOut.length === 0 && short.length > 0 && (
        <div role="alert" className="rounded-card border-[1.5px] border-warn bg-warn-tint p-4">
          {short.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-3">
              <p className="text-body font-semibold text-warn">
                Only {i.left} {i.name} left
              </p>
              <Button variant="secondary" onClick={() => setQty(i.id, i.left)}>
                Take {i.left}
              </Button>
            </div>
          ))}
        </div>
      )}
      {!error && soldOut.length === 0 && balance !== null && !affordable && (
        <div role="alert" className="rounded-card border-[1.5px] border-warn bg-warn-tint p-4">
          <p className="text-body font-semibold text-warn">Not enough balance</p>
          <p className="text-caption">Remove an item to continue.</p>
        </div>
      )}

      <p className="text-caption text-muted">
        You pay at the counter. To change how many, go back to the menu.
      </p>

      <div className="flex-1" />
      <Button full onClick={confirm} disabled={!canConfirm} aria-busy={busy}>
        {busy ? "Confirming…" : "Confirm order"}
      </Button>
    </main>
  );
}

function messageFor(e: unknown, menu: { id: string; name: string }[]): string {
  if (e instanceof ApiError) {
    const name = menu.find((m) => m.id === e.body.itemId)?.name;
    switch (e.code) {
      case "sold_out":
        return `${name ?? "A dish"} just sold out. Remove it to confirm the rest.`;
      case "not_enough_balance":
        return `Not enough balance. You have ${formatGhs(Number(e.body.balancePesewas ?? 0))}. Remove an item to continue.`;
      case "no_meal_plan":
        return "Your account has no Meal Plan. Ask at the counter.";
      case "has_open_order":
        return "You already have an order today.";
    }
    if (e.status === 401) return "You were signed out. Log in again.";
  }
  return "That didn't go through. Check the connection and try again.";
}

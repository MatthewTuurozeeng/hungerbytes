import {
  canAfford,
  canAffordItems,
  cartTotal,
  formatGhs,
  formatPin,
  isAvailable,
  remaining,
  type CurrentOrder,
  type MenuTodayItem,
} from "@hungerbytes/core";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { ApiError, api } from "../../lib/api";
import { useMenuToday } from "../../lib/menu";
import { BackLink, Button, Chip, DishRow } from "../../ui";
import { MenuSections } from "./MenuSections";
import { useStudent } from "./StudentContext";

/**
 * S6 · Edit order. The same list as S3 with the same labels, Add / Added ✓
 * (fix 6). Dishes taken out of the order stay greyed with "Removed · Undo".
 * Saving keeps the PIN, the ticket and the place in the queue.
 */
export function S6Edit() {
  const navigate = useNavigate();
  const { order, setOrder, balance } = useStudent();
  const { menu } = useMenuToday();
  /** Item IDs in the edited order; null until the student changes something. */
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const original = order.items.map((i) => i.itemId);
  const ids = draft ?? original;
  const changed = ids.length !== original.length || ids.some((id) => !original.includes(id));

  // Dishes already in the order keep the price they were ordered at.
  const priceOf = (id: string) =>
    order.items.find((i) => i.itemId === id)?.pricePesewas ??
    menu?.items.find((m) => m.id === id)?.pricePesewas ??
    0;
  const draftItems = ids.map((id) => ({ itemId: id, pricePesewas: priceOf(id) }));
  const newlySoldOut = ids.filter((id) => {
    const m = menu?.items.find((x) => x.id === id);
    return !original.includes(id) && m && !isAvailable(m);
  });
  const affordable = balance !== null && canAffordItems(balance, draftItems);
  const canSave =
    changed && ids.length > 0 && affordable && newlySoldOut.length === 0 && !busy && !!menu;

  const toggle = (id: string) => {
    setError(null);
    setDraft(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  };

  function stateOf(item: MenuTodayItem) {
    const inOrder = original.includes(item.id);
    const inDraft = ids.includes(item.id);
    if (inOrder) return inDraft ? ("added" as const) : ("removed" as const);
    if (inDraft) return isAvailable(item) ? ("added" as const) : ("remove" as const);
    if (!isAvailable(item)) return "soldout" as const;
    if (balance === null || !canAfford(balance, draftItems, item)) return "unaffordable" as const;
    return "add" as const;
  }

  async function save() {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ order: CurrentOrder }>("/orders/current", {
        method: "PATCH",
        body: JSON.stringify({ itemIds: ids }),
      });
      setOrder(r.order);
      navigate("/order", { replace: true });
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.code === "no_open_order") {
        setOrder(null);
        return;
      }
      setError(messageFor(e, menu?.items ?? []));
    }
  }

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BackLink to="/order" />
          <h1 className="font-display text-screen font-bold">Edit order</h1>
        </div>
        <Chip tone="good">PIN {formatPin(order.pin)}</Chip>
      </header>
      <p className="text-caption text-muted">Your PIN and place in the queue stay the same</p>

      {!menu && (
        <p role="status" className="text-muted">
          Loading…
        </p>
      )}
      <MenuSections
        items={menu?.items ?? []}
        row={(item) => {
          const state = stateOf(item);
          return (
            <DishRow
              id={item.id}
              category={item.category}
              description={item.description}
              imageUrl={item.imageUrl}
              name={item.name}
              pricePesewas={original.includes(item.id) ? priceOf(item.id) : item.pricePesewas}
              state={state}
              note={state === "remove" ? "Just sold out" : undefined}
              onAction={() => toggle(item.id)}
            />
          );
        }}
      />

      <section className="card flex flex-col gap-2" aria-label="New total">
        <div className="flex justify-between">
          <span>New total</span>
          <span>{formatGhs(cartTotal(draftItems))}</span>
        </div>
        <div className="flex justify-between">
          <span>Balance after</span>
          <span>{balance === null ? "…" : formatGhs(remaining(balance, draftItems))}</span>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-card border-[1.5px] border-warn bg-warn-tint p-4">
          <p className="text-body font-semibold text-warn">{error}</p>
        </div>
      )}
      {!error && ids.length === 0 && (
        <p role="status" className="card text-body">
          An order needs at least one dish. To remove everything, cancel the order instead.
        </p>
      )}
      {!error && balance !== null && !affordable && (
        <div role="alert" className="rounded-card border-[1.5px] border-warn bg-warn-tint p-4">
          <p className="text-body font-semibold text-warn">Not enough balance</p>
          <p className="text-caption">Remove an item to save.</p>
        </div>
      )}

      <div className="flex-1" />
      <Button full onClick={save} disabled={!canSave} aria-busy={busy}>
        {busy ? "Saving…" : "Save changes"}
      </Button>
    </main>
  );
}

function messageFor(e: unknown, menu: { id: string; name: string }[]): string {
  if (e instanceof ApiError) {
    const name = menu.find((m) => m.id === e.body.itemId)?.name;
    switch (e.code) {
      case "sold_out":
        return `${name ?? "A dish"} just sold out. Remove it to save the rest.`;
      case "not_enough_balance":
        return `Not enough balance. You have ${formatGhs(Number(e.body.balancePesewas ?? 0))}.`;
      case "already_paid":
        return "Your order has been paid, so it can't be changed.";
    }
    if (e.status === 401) return "You were signed out. Log in again.";
  }
  return "That didn't go through. Check the connection and try again.";
}

import {
  MAX_PER_ITEM,
  cartTotal,
  formatGhs,
  formatPin,
  isAvailable,
  remaining,
  splitPayment,
  topUpFor,
  type CurrentOrder,
  type MenuTodayItem,
  type OrderLine,
  type TopUpMethod,
} from "@hungerbytes/core";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { ApiError, api } from "../../lib/api";
import { useMenuToday } from "../../lib/menu";
import { BackLink, Button, Chip, DishRow } from "../../ui";
import { MenuBrowser } from "./MenuBrowser";
import { useStudent } from "./StudentContext";
import { SplitRows, TopUpChoice } from "./TopUpChoice";

/**
 * S6 · Edit order. The same list as S3 with the same labels: Add, then − n +
 * for the portions (fix 6). Dishes taken out of the order stay greyed with
 * "Removed · Undo". Saving keeps the PIN, the ticket and the place in the queue.
 * Going past the Meal Plan balance asks how the rest is paid at the counter
 * (cash or MoMo), starting on what the student chose when ordering.
 */
export function S6Edit() {
  const navigate = useNavigate();
  const { order, setOrder, balance, isFavourite, toggleFavourite } = useStudent();
  const { menu } = useMenuToday();
  /** The edited order's lines; null until the student changes something. */
  const [draft, setDraft] = useState<OrderLine[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A new choice of how to pay the rest; null keeps the order's. */
  const [pickedTopUp, setPickedTopUp] = useState<TopUpMethod | null>(null);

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

  const lines = draft ?? order.items.map((i) => ({ itemId: i.itemId, qty: i.qty }));
  /** Portions the order holds now; going back up to these needs no stock. */
  const heldQty = (id: string) => order.items.find((i) => i.itemId === id)?.qty ?? 0;
  const qtyOf = (id: string) => lines.find((l) => l.itemId === id)?.qty ?? 0;
  const ids = lines.map((l) => l.itemId);
  const changed =
    lines.length !== order.items.length || lines.some((l) => l.qty !== heldQty(l.itemId));

  // Dishes already in the order keep the price they were ordered at.
  const priceOf = (id: string) =>
    order.items.find((i) => i.itemId === id)?.pricePesewas ??
    menu?.items.find((m) => m.id === id)?.pricePesewas ??
    0;
  const draftItems = lines.map((l) => ({ ...l, pricePesewas: priceOf(l.itemId) }));
  /** Lines that need more portions than are left to take. */
  const newlySoldOut = lines.flatMap((l) => {
    const extra = l.qty - heldQty(l.itemId);
    const m = menu?.items.find((x) => x.id === l.itemId);
    return extra > 0 && m && (!isAvailable(m) || extra > m.left) ? [l.itemId] : [];
  });
  const split = balance === null ? null : splitPayment(balance, draftItems);
  const topUp = split?.topUp ?? 0;
  // `?? null`: an order saved on the phone by an older version has no topUpMethod.
  const savedTopUp = order.topUpMethod ?? null;
  const topUpMethod = pickedTopUp ?? savedTopUp;
  const canSave =
    (changed || (topUp > 0 && topUpMethod !== savedTopUp)) &&
    ids.length > 0 &&
    split !== null &&
    (topUp === 0 || topUpMethod !== null) &&
    newlySoldOut.length === 0 &&
    !busy &&
    !!menu;

  const setQty = (id: string, qty: number) => {
    setError(null);
    const n = Math.max(0, Math.min(MAX_PER_ITEM, qty));
    setDraft(
      n === 0
        ? lines.filter((l) => l.itemId !== id)
        : ids.includes(id)
          ? lines.map((l) => (l.itemId === id ? { ...l, qty: n } : l))
          : [...lines, { itemId: id, qty: n }],
    );
  };

  /** One more portion: back up to what the order holds, or more if some are left. */
  const canMore = (item: MenuTodayItem) => {
    const qty = qtyOf(item.id);
    const held = heldQty(item.id);
    const stockOk = qty < held || (isAvailable(item) && qty - held < item.left);
    return qty < MAX_PER_ITEM && stockOk;
  };

  function stateOf(item: MenuTodayItem) {
    const inOrder = heldQty(item.id) > 0;
    const inDraft = qtyOf(item.id) > 0;
    if (inOrder) return inDraft ? ("added" as const) : ("removed" as const);
    if (inDraft) return isAvailable(item) ? ("added" as const) : ("remove" as const);
    if (!isAvailable(item)) return "soldout" as const;
    return "add" as const;
  }

  async function save() {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ order: CurrentOrder }>("/orders/current", {
        method: "PATCH",
        body: JSON.stringify({
          items: lines,
          ...(topUp > 0 && topUpMethod ? { topUp: topUpMethod } : {}),
        }),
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
      <MenuBrowser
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
              pricePesewas={heldQty(item.id) > 0 ? priceOf(item.id) : item.pricePesewas}
              state={state}
              note={
                state === "remove"
                  ? "Just sold out"
                  : newlySoldOut.includes(item.id)
                    ? `Only ${item.left} more left`
                    : undefined
              }
              topUpPesewas={
                balance === null
                  ? 0
                  : topUpFor(balance, draftItems, { pricePesewas: item.pricePesewas })
              }
              // Add puts in one; Undo brings back what the order held; Remove takes it out.
              onAction={() =>
                setQty(item.id, state === "add" ? 1 : state === "removed" ? heldQty(item.id) : 0)
              }
              qty={qtyOf(item.id)}
              onLess={() => setQty(item.id, qtyOf(item.id) - 1)}
              onMore={() => canMore(item) && setQty(item.id, qtyOf(item.id) + 1)}
              canMore={canMore(item)}
              favourite={isFavourite(item.id)}
              onFavourite={() => toggleFavourite(item.id, item.name)}
            />
          );
        }}
      />

      <section className="card flex flex-col gap-2" aria-label="New total">
        <div className="flex justify-between">
          <span>New total</span>
          <span>{formatGhs(cartTotal(draftItems))}</span>
        </div>
        {split && topUp > 0 && (
          <SplitRows mealPlanPesewas={split.mealPlan} topUpPesewas={topUp} method={topUpMethod} />
        )}
        <div className="flex justify-between">
          <span>Meal Plan after</span>
          <span>
            {balance === null ? "…" : formatGhs(Math.max(0, remaining(balance, draftItems)))}
          </span>
        </div>
      </section>

      {split && topUp > 0 && (
        <TopUpChoice
          mealPlanPesewas={split.mealPlan}
          topUpPesewas={topUp}
          method={topUpMethod}
          onMethod={(m) => {
            setPickedTopUp(m);
            setError(null);
          }}
        />
      )}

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
        return `Your Meal Plan balance is now ${formatGhs(Number(e.body.balancePesewas ?? 0))}. Choose how to pay the rest, or remove an item.`;
      case "already_paid":
        return "Your order has been paid, so it can't be changed.";
    }
    if (e.status === 401) return "You were signed out. Log in again.";
  }
  return "That didn't go through. Check the connection and try again.";
}

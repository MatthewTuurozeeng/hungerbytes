import {
  MAX_PER_ITEM,
  cartTotal,
  formatGhs,
  isAvailable,
  isLow,
  leftLabel,
  splitPayment,
  topUpFor,
  type MenuTodayItem,
  type OrderLine,
} from "@hungerbytes/core";
import { useLocation, useNavigate } from "react-router";
import { useMenuToday } from "../../lib/menu";
import { BackLink, Button, Chip, DishRow } from "../../ui";
import { MenuBrowser } from "./MenuBrowser";
import { useStudent } from "./StudentContext";

const itemsLabel = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/**
 * S3 · Today's menu. Portions update live; sold-out dishes show a plain
 * "Sold out" tag (fix 16). A dish the balance can't cover can still be added:
 * under its price it says how much more would be paid by cash or MoMo at the
 * counter (fix 7, now with a top-up), and S4 asks which. Once added, − n + sets
 * how many portions (up to what is left and MAX_PER_ITEM).
 * Search and the section buttons (MenuBrowser) save scrolling; ☆ keeps a dish
 * in the student's favourites, and "★ Favourites" shows just those.
 */
export function S3Menu() {
  const navigate = useNavigate();
  const { cart, qtyOf, setQty, remove, balance, order, isFavourite, toggleFavourite } =
    useStudent();
  // S2's "Order from favourites" opens the menu on them.
  const start = (useLocation().state as { show?: "favourites" } | null)?.show;
  const { menu, error, reload } = useMenuToday();

  const cartItems = cartLines(cart, menu?.items ?? []);
  const portions = cartItems.reduce((n, i) => n + i.qty, 0);
  const hasOrder = !!order;

  /** One more portion: some left and under the most per item. Past the balance is a top-up. */
  const canMore = (item: MenuTodayItem) => {
    const qty = qtyOf(item.id);
    return isAvailable(item) && qty < item.left && qty < MAX_PER_ITEM;
  };
  const topUp = balance === null ? 0 : splitPayment(balance, cartItems).topUp;

  function stateOf(item: MenuTodayItem) {
    const inCart = qtyOf(item.id) > 0;
    if (hasOrder) return isAvailable(item) ? ("view" as const) : ("soldout" as const);
    if (inCart) return isAvailable(item) ? ("added" as const) : ("remove" as const);
    if (!isAvailable(item)) return "soldout" as const;
    return "add" as const;
  }

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BackLink to="/" />
          <h1 className="font-display text-screen font-bold">Today's menu</h1>
        </div>
        {/* Always "GH₵ X left" (fix 2). */}
        {balance !== null && !hasOrder && (
          <Chip tone={topUp > 0 ? "info" : "good"}>{leftLabel(balance, cartItems)}</Chip>
        )}
      </header>
      <p className="text-caption text-muted">Lunch · Hallmark</p>

      {hasOrder && (
        <p className="card text-body">
          You already have an order today. Show its PIN at the counter.
        </p>
      )}
      {error && (
        <p role="alert" className="card text-body">
          Couldn't load the menu.{" "}
          <button className="font-semibold text-info underline" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {!menu && !error && (
        <p role="status" className="text-muted">
          Loading…
        </p>
      )}
      {menu?.items.length === 0 && <p className="text-muted">No menu yet today.</p>}

      <MenuBrowser
        items={menu?.items ?? []}
        start={start}
        row={(item) => {
          const state = stateOf(item);
          return (
            <DishRow
              id={item.id}
              category={item.category}
              description={item.description}
              imageUrl={item.imageUrl}
              name={item.name}
              pricePesewas={item.pricePesewas}
              state={state}
              note={
                state === "remove"
                  ? "Just sold out"
                  : isLow(item)
                    ? `Only ${item.left} left`
                    : undefined
              }
              topUpPesewas={balance === null ? 0 : topUpFor(balance, cartItems, item)}
              onAction={() => (state === "add" ? setQty(item.id, 1) : remove(item.id))}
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

      <div className="flex-1" />
      {/* Kept in view at the bottom while scrolling a long menu. */}
      <div className="sticky bottom-0 -mx-5 bg-gradient-to-t from-app from-60% to-transparent px-5 pt-6 pb-1">
        {hasOrder ? (
          <Button full onClick={() => navigate("/order")}>
            View my order
          </Button>
        ) : (
          cartItems.length > 0 && (
            <Button full onClick={() => navigate("/review")}>
              {itemsLabel(portions)} · {formatGhs(cartTotal(cartItems))} · Review →
            </Button>
          )
        )}
      </div>
    </main>
  );
}

/** The cart's dishes as on today's menu, each with its portions. Dishes no longer on it are left out. */
export function cartLines<T extends { id: string }>(
  cart: readonly OrderLine[],
  items: readonly T[],
): (T & { qty: number })[] {
  return cart.flatMap((l) => {
    const m = items.find((i) => i.id === l.itemId);
    return m ? [{ ...m, qty: l.qty }] : [];
  });
}

import {
  canAfford,
  cartTotal,
  formatGhs,
  isAvailable,
  isLow,
  leftLabel,
  type MenuTodayItem,
} from "@hungerbytes/core";
import { Link, useNavigate } from "react-router";
import { useMenuToday } from "../../lib/menu";
import { Button, Chip, DishRow } from "../../ui";
import { useStudent } from "./StudentContext";

export const itemsLabel = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/**
 * S3 · Today's menu. Portions update live; sold-out dishes show a plain
 * "Sold out" tag (fix 16). Add is disabled on dishes the balance cannot cover,
 * with "Not enough balance" under the price (fix 7).
 */
export function S3Menu() {
  const navigate = useNavigate();
  const { cart, toggle, balance, order } = useStudent();
  const { menu, error, reload } = useMenuToday();

  const cartItems = menu ? menu.items.filter((i) => cart.includes(i.id)) : [];
  const hasOrder = !!order;

  function stateOf(item: MenuTodayItem) {
    const inCart = cart.includes(item.id);
    if (hasOrder) return isAvailable(item) ? ("view" as const) : ("soldout" as const);
    if (inCart) return isAvailable(item) ? ("added" as const) : ("remove" as const);
    if (!isAvailable(item)) return "soldout" as const;
    if (balance === null || !canAfford(balance, cartItems, item)) return "unaffordable" as const;
    return "add" as const;
  }

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {/* Back arrow at the top left, keeping the cart (fix 1). */}
          <Link
            to="/"
            aria-label="Back"
            className="-ml-2 inline-flex size-11 items-center justify-center rounded-button text-screen focus-visible:outline-2 focus-visible:outline-info"
          >
            ←
          </Link>
          <h1 className="font-display text-screen font-bold">Today's menu</h1>
        </div>
        {/* Always "GH₵ X left" (fix 2). */}
        {balance !== null && !hasOrder && <Chip tone="good">{leftLabel(balance, cartItems)}</Chip>}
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

      <ul className="flex flex-col gap-3" aria-label="Dishes">
        {menu?.items.map((item) => {
          const state = stateOf(item);
          return (
            <li key={item.id}>
              <DishRow
                name={item.name}
                pricePesewas={item.pricePesewas}
                state={state}
                note={
                  state === "remove"
                    ? "Just sold out"
                    : isLow(item) && state !== "unaffordable"
                      ? `Only ${item.left} left`
                      : undefined
                }
                onAction={() => toggle(item.id)}
              />
            </li>
          );
        })}
      </ul>

      <div className="flex-1" />
      {hasOrder ? (
        <Button full onClick={() => navigate("/order")}>
          View my order
        </Button>
      ) : (
        cartItems.length > 0 && (
          <Button full onClick={() => navigate("/review")}>
            {itemsLabel(cartItems.length)} · {formatGhs(cartTotal(cartItems))} · Review →
          </Button>
        )
      )}
    </main>
  );
}

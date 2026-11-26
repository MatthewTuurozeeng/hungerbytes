import { isAvailable, isLow, leftLabel } from "@hungerbytes/core";
import { Link } from "react-router";
import { useBalance, useMenuToday } from "../../lib/menu";
import { Chip, DishRow } from "../../ui";

/**
 * S3 · Today's menu. Portions update live; sold-out dishes show a plain
 * "Sold out" tag instead of a button (fix 16). Adding to an order comes in F6.
 */
export function S3Menu() {
  const balance = useBalance();
  const { menu, error, reload } = useMenuToday();

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {/* Back arrow at the top left (fix 1). */}
          <Link
            to="/"
            aria-label="Back"
            className="-ml-2 inline-flex size-11 items-center justify-center rounded-button text-screen focus-visible:outline-2 focus-visible:outline-info"
          >
            ←
          </Link>
          <h1 className="font-display text-screen font-bold">Today's menu</h1>
        </div>
        {balance !== null && <Chip tone="good">{leftLabel(balance, [])}</Chip>}
      </header>
      <p className="text-caption text-muted">Lunch · Hallmark</p>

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
        {menu?.items.map((item) => (
          <li key={item.id}>
            <DishRow
              name={item.name}
              pricePesewas={item.pricePesewas}
              state={isAvailable(item) ? "view" : "soldout"}
              note={isLow(item) ? `Only ${item.left} left` : undefined}
            />
          </li>
        ))}
      </ul>
    </main>
  );
}

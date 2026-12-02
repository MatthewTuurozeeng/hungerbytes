import {
  formatGhs,
  formatPin,
  isAvailable,
  isLow,
  type Favourite,
  type MenuToday,
} from "@hungerbytes/core";
import { Link, useNavigate } from "react-router";
import { useMenuToday } from "../../lib/menu";
import { useSession } from "../../lib/session";
import { Button, DishRow } from "../../ui";
import { MenuSections } from "./MenuSections";
import { useStudent } from "./StudentContext";
import { BrandName } from "../../ui/BrandName";

/** "Counter is busy · about 8 min wait", from the live queue. */
function waitLine({ waitSec, queueTriggerMinutes, open }: MenuToday["counter"]): string {
  if (!open) return "Counter closed · nobody is serving yet";
  if (waitSec < 60) return "No queue · come straight to the counter";
  const min = Math.ceil(waitSec / 60);
  return waitSec > queueTriggerMinutes * 60
    ? `Counter is busy · about ${min} min wait`
    : `Short queue · about ${min} min wait`;
}

/**
 * S2 · Home: balance, how busy the counter is, the student's favourites (each
 * saying whether it can be had today), and today's menu with photos and
 * prices. "Start my order" at the bottom opens S3 to add dishes; "Order from
 * favourites" opens it on the favourites.
 */
export function S2Home() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  // Dishes are starred on the menu (S3, S6), where the bar at the bottom can't cover the
  // star; S2's rows stay view-only and the card below shows the favourites.
  const { balance, balanceFailed, order, notice, favourites } = useStudent();
  const { menu, error, reload } = useMenuToday();

  // Same data as S3, with the photos; sold-out dishes are left off (fix 8).
  // Ordering happens on S3, from the button at the bottom.
  const available = menu?.items.filter((i) => isAvailable(i));

  return (
    <main className="screen-phone">
      {/* No balance chip on S2: the card below shows it (fix 2). */}
      <header className="flex items-center justify-between gap-3">
        <p className="font-display text-bar font-bold">
          <BrandName />
        </p>
        <Link
          to="/history"
          className="inline-flex min-h-11 items-center rounded-button px-2 text-body font-semibold text-info focus-visible:outline-2 focus-visible:outline-info"
        >
          Order history
        </Link>
      </header>
      <h1 className="font-display text-screen font-bold">Hi, {user?.displayName.split(" ")[0]}</h1>
      <p className="text-caption text-muted">Student ID and Meal Plan linked</p>
      {notice && (
        <p
          role="status"
          className={`rounded-card p-3 text-body font-semibold ${
            notice.tone === "warn" ? "bg-warn-tint text-warn" : "bg-good-tint text-good"
          }`}
        >
          {notice.text}
        </p>
      )}

      <section className="card" aria-label="Meal Plan balance">
        <p className="text-caption text-muted">Meal Plan balance</p>
        {balanceFailed ? (
          <p className="text-body">Couldn't load your balance. Check the connection.</p>
        ) : (
          <p className="font-display text-number font-bold">
            {balance === null ? "…" : formatGhs(balance)}
          </p>
        )}
      </section>

      <section className="card" aria-label="Counter">
        <p className="text-caption text-muted">Hallmark · Lunch</p>
        <p className="text-body font-semibold" aria-live="polite">
          {order?.status === "CALLED"
            ? "Your turn · come to the counter now"
            : order
              ? `${order.ahead} ahead of you · about ${Math.max(1, Math.ceil(order.waitSec / 60))} min`
              : menu
                ? waitLine(menu.counter)
                : "…"}
        </p>
      </section>

      {menu && favourites && favourites.length > 0 && (
        <FavouritesCard
          favourites={favourites}
          menu={menu}
          canOrder={!order}
          onOrder={() => navigate("/menu", { state: { show: "favourites" } })}
        />
      )}

      <section aria-labelledby="today-heading" className="flex flex-col gap-1">
        <h2 id="today-heading" className="pt-2 font-display text-screen font-bold">
          Today's menu
        </h2>
        <p className="text-caption text-muted">Lunch · Hallmark</p>
        {error ? (
          <p role="alert" className="card text-body">
            Couldn't load the menu.{" "}
            <button className="font-semibold text-info underline" onClick={reload}>
              Try again
            </button>
          </p>
        ) : !available ? (
          <p role="status" className="text-muted">
            Loading…
          </p>
        ) : menu?.items.length === 0 ? (
          <p className="card text-body">No menu yet today. Check back soon.</p>
        ) : available.length === 0 ? (
          <p className="card text-body">Everything is sold out for now.</p>
        ) : (
          <MenuSections
            level={3}
            items={available}
            row={(item) => (
              <DishRow
                id={item.id}
                name={item.name}
                category={item.category}
                description={item.description}
                imageUrl={item.imageUrl}
                pricePesewas={item.pricePesewas}
                state="view"
                note={isLow(item) ? `Only ${item.left} left` : undefined}
              />
            )}
          />
        )}
      </section>

      <div className="flex-1" />
      {/* Kept in view at the bottom while scrolling the menu. */}
      <div className="sticky bottom-0 -mx-5 bg-gradient-to-t from-app from-60% to-transparent px-5 pt-6 pb-1">
        {order ? (
          <Button full onClick={() => navigate("/order")}>
            View my order · PIN {formatPin(order.pin)}
          </Button>
        ) : (
          <Button full onClick={() => navigate("/menu")}>
            Start my order
          </Button>
        )}
      </div>
      <Button
        variant="tertiary"
        onClick={async () => {
          await logout();
          navigate("/login", { replace: true });
        }}
      >
        Log out
      </Button>
    </main>
  );
}

/**
 * Your favourites at a glance: which can be had today, which are sold out, and
 * which aren't on today's menu (turned off; they stay favourites). Tapping
 * "Order from favourites" opens the menu on them.
 */
function FavouritesCard({
  favourites,
  menu,
  canOrder,
  onOrder,
}: {
  favourites: Favourite[];
  menu: MenuToday;
  canOrder: boolean;
  onOrder(): void;
}) {
  const rows = favourites.map((f) => {
    const item = menu.items.find((i) => i.id === f.id);
    const status = !item
      ? { text: "Not on today's menu", tone: "text-muted" }
      : !isAvailable(item)
        ? { text: "Sold out today", tone: "text-warn" }
        : isLow(item)
          ? { text: `${formatGhs(item.pricePesewas)} · only ${item.left} left`, tone: "text-warn" }
          : { text: formatGhs(item.pricePesewas), tone: "text-muted" };
    return { ...f, available: !!item && isAvailable(item), status };
  });
  const any = rows.some((r) => r.available);
  return (
    <section aria-labelledby="fav-heading" className="card flex flex-col gap-2">
      <h2 id="fav-heading" className="font-display text-bar font-bold">
        ★ Your favourites
      </h2>
      <ul className="flex flex-col" aria-label="Your favourites">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex min-h-9 items-center justify-between gap-3 border-b border-line py-1 last:border-0"
          >
            <span className={`truncate text-body ${r.available ? "font-semibold" : "text-muted"}`}>
              {r.name}
            </span>
            <span className={`shrink-0 text-caption font-semibold ${r.status.tone}`}>
              {r.status.text}
            </span>
          </li>
        ))}
      </ul>
      {!any && (
        <p className="text-caption text-muted">None of your favourites can be ordered right now.</p>
      )}
      {canOrder && any && (
        <Button variant="secondary" full onClick={onOrder}>
          Order from favourites
        </Button>
      )}
    </section>
  );
}

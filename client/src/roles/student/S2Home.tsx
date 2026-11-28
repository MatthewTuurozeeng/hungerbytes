import { formatGhs, formatPin, isAvailable, isLow, type MenuToday } from "@hungerbytes/core";
import { Link, useNavigate } from "react-router";
import { useMenuToday } from "../../lib/menu";
import { useSession } from "../../lib/session";
import { Button, DishRow } from "../../ui";
import { MenuSections } from "./MenuSections";
import { useStudent } from "./StudentContext";
import { BrandName } from "../../ui/BrandName";

/** "Counter is busy · about 8 min wait", from the live queue. */
export function waitLine({ waitSec, queueTriggerMinutes, open }: MenuToday["counter"]): string {
  if (!open) return "Counter closed · nobody is serving yet";
  if (waitSec < 60) return "No queue · come straight to the counter";
  const min = Math.ceil(waitSec / 60);
  return waitSec > queueTriggerMinutes * 60
    ? `Counter is busy · about ${min} min wait`
    : `Short queue · about ${min} min wait`;
}

/**
 * S2 · Home: balance, how busy the counter is, and today's menu with photos
 * and prices. "Start my order" at the bottom opens S3 to add dishes.
 */
export function S2Home() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  const { balance, balanceFailed, order, notice } = useStudent();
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

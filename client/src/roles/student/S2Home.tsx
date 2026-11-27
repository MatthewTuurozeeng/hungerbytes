import { formatGhs, formatPin, isAvailable, type MenuToday } from "@hungerbytes/core";
import { useNavigate } from "react-router";
import { useMenuToday } from "../../lib/menu";
import { useSession } from "../../lib/session";
import { Button } from "../../ui";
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

/** S2 · Home: balance, how busy the counter is, and what is on today. */
export function S2Home() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  const { balance, balanceFailed, order, notice } = useStudent();
  const { menu, error, reload } = useMenuToday();

  // Same data as S3; sold-out dishes are left off (fix 8). The main dishes by name;
  // sides and drinks are summed up, so the card stays short.
  const available = menu?.items.filter((i) => isAvailable(i));
  const today = available?.filter((i) => i.category === "main").map((i) => i.name);
  const extras = available?.some((i) => i.category !== "main");

  return (
    <main className="screen-phone">
      {/* No balance chip on S2: the card below shows it (fix 2). */}
      <header>
        <p className="font-display text-bar font-bold">
          <BrandName />
        </p>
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

      <section className="card" aria-label="Today's menu">
        <p className="text-caption text-muted">Today</p>
        {error ? (
          <p role="alert" className="text-body">
            Couldn't load the menu.{" "}
            <button className="font-semibold text-info underline" onClick={reload}>
              Try again
            </button>
          </p>
        ) : (
          <p className="text-body">
            {!today
              ? "…"
              : menu?.items.length === 0
                ? "No menu yet today. Check back soon."
                : today.length
                  ? `${today.join(" · ")}${extras ? ", plus sides and drinks" : ""}`
                  : extras
                    ? "Sides and drinks only for now"
                    : "Everything is sold out for now"}
          </p>
        )}
      </section>

      <div className="flex-1" />
      {order ? (
        <Button full onClick={() => navigate("/order")}>
          View my order · PIN {formatPin(order.pin)}
        </Button>
      ) : (
        <Button full onClick={() => navigate("/menu")}>
          See today's menu
        </Button>
      )}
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

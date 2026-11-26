import { formatPin } from "@hungerbytes/core";
import { Navigate, useNavigate } from "react-router";
import { clock, minutesUntil } from "../../lib/time";
import { BackLink, Button, Chip } from "../../ui";
import { useNow } from "./S5Order";
import { useStudent } from "./StudentContext";

export const aboutMin = (waitSec: number) => `About ${Math.max(1, Math.ceil(waitSec / 60))} min`;

/**
 * S7 · Virtual queue. People ahead counts down live as the counter serves;
 * at `callAtPeopleLeft` the student is called. "Held until" is always shown
 * (fix 15), so nobody wonders how long their food waits.
 */
export function S7Queue() {
  const navigate = useNavigate();
  const { order } = useStudent();
  const now = useNow();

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

  const called = order.status === "CALLED";

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BackLink to="/order" />
          <h1 className="font-display text-screen font-bold">Virtual queue</h1>
        </div>
        {called ? <Chip tone="good">Come now</Chip> : <Chip tone="warn">Counter busy</Chip>}
      </header>
      <p className="text-caption text-muted">
        {called ? "Your food is ready to collect." : "No need to stand in line. Keep studying."}
      </p>

      <section
        className="card flex flex-col items-center gap-2 py-6"
        aria-label="Your place"
        aria-live="polite"
      >
        {called ? (
          <>
            <p className="font-display text-number font-bold text-good">It's your turn</p>
            <p className="text-body font-semibold">Come to the counter now</p>
          </>
        ) : (
          <>
            <p className="text-caption text-muted">People ahead of you</p>
            <p className="font-display text-[80px] font-bold leading-none text-info">
              {order.ahead}
            </p>
            <p className="text-body font-semibold">{aboutMin(order.waitSec)}</p>
          </>
        )}
      </section>

      {!called && (
        <p className="card text-caption text-muted">
          We'll alert you when {order.callAtPeopleLeft}{" "}
          {order.callAtPeopleLeft === 1 ? "person is" : "people are"} left.
        </p>
      )}

      <section className="card flex items-center justify-between" aria-label="Your PIN">
        <span className="text-body font-semibold">Your PIN</span>
        <span className="font-display text-bar font-bold">{formatPin(order.pin)}</span>
      </section>

      <p className="text-caption text-muted">
        {called
          ? `Come within ${minutesUntil(order.deadline, now)} min: food held until ${clock(order.deadline)}`
          : `Food held until ${clock(order.deadline)} (${minutesUntil(order.deadline, now)} min)`}
      </p>

      <div className="flex-1" />
      <Button variant="secondary" full onClick={() => navigate("/order")}>
        View my order
      </Button>
    </main>
  );
}

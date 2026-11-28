import { formatGhs, paymentLabel, type HistoryOrder } from "@hungerbytes/core";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { dayLabel, itemsSummary, statusLabel } from "../../lib/history";
import { clock } from "../../lib/time";
import { BackLink, Button, Chip } from "../../ui";

type Page = { orders: HistoryOrder[]; nextBefore: string | null };

/**
 * S8 · Order history: every order the student has placed, newest first, with
 * the day, ticket, items, total and how it was paid. A row opens S9. Older
 * orders load 20 at a time.
 */
export function S8History() {
  const [orders, setOrders] = useState<HistoryOrder[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  /** A page of orders: the newest, or those before `before`. */
  const fetchPage = (before: string | null) =>
    api<Page>(`/orders/history${before ? `?before=${encodeURIComponent(before)}` : ""}`);

  useEffect(() => {
    let live = true;
    fetchPage(null)
      .then((page) => {
        if (!live) return;
        setOrders(page.orders);
        setNext(page.nextBefore);
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, []);

  /** "Show older orders", or "Try again" after a failure. */
  async function load(before: string | null) {
    setLoading(true);
    setError(false);
    try {
      const page = await fetchPage(before);
      setOrders((o) => (before ? [...(o ?? []), ...page.orders] : page.orders));
      setNext(page.nextBefore);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="screen-phone">
      <header className="flex items-center gap-2">
        <BackLink to="/" />
        <h1 className="font-display text-screen font-bold">Order history</h1>
      </header>

      {error && (
        <p role="alert" className="card text-body">
          Couldn't load your orders.{" "}
          <button
            className="font-semibold text-info underline"
            onClick={() => void load(orders?.length ? next : null)}
          >
            Try again
          </button>
        </p>
      )}
      {orders === null && !error && (
        <p role="status" className="text-muted">
          Loading…
        </p>
      )}
      {orders?.length === 0 && (
        <p className="card text-body">No orders yet. Your orders will show here.</p>
      )}

      {orders && orders.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label="Your orders">
          {orders.map((o) => {
            const status = statusLabel(o.status);
            const paid = paymentLabel(o);
            return (
              <li key={o.id}>
                <Link
                  to={`/history/${o.id}`}
                  className="card flex flex-col gap-1 focus-visible:outline-2 focus-visible:outline-info"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-body font-semibold">
                      {dayLabel(o.date)} · {clock(o.confirmedAt)} · #{o.ticket}
                    </span>
                    <Chip tone={status.tone}>{status.text}</Chip>
                  </span>
                  <span className="truncate text-caption text-muted">{itemsSummary(o.items)}</span>
                  <span className="flex justify-between text-caption">
                    <span>{paid ?? "Not charged"}</span>
                    <span className="font-semibold">{formatGhs(o.totalPesewas)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {next && !error && (
        <Button variant="secondary" full onClick={() => void load(next)} disabled={loading}>
          {loading ? "Loading…" : "Show older orders"}
        </Button>
      )}
    </main>
  );
}

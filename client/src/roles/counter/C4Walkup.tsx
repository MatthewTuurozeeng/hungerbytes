import {
  MENU_CATEGORIES,
  formatGhs,
  type ChargeReceipt,
  type MenuTodayItem,
} from "@hungerbytes/core";
import { useRef, useState } from "react";
import { ApiError, api } from "../../lib/api";
import { useKeys } from "../../lib/keys";
import type { useMenuToday } from "../../lib/menu";
import { Button, Chip } from "../../ui";
import { CATEGORY_LABEL } from "../../ui/food/FoodImage";
import { DishTile } from "./DishTile";
import { JumpToSummary } from "./JumpToSummary";

type Method = "cash" | "momo";
const METHOD_LABEL: Record<Method, string> = { cash: "cash", momo: "mobile money" };

/** Number keys 1–6 add one of the first six dishes (fix 21). */
const SHORTCUTS = 6;

interface Line {
  itemId: string;
  qty: number;
}

/**
 * C4 · Walk-up order: a visitor or non-Meal Plan customer pays cash or mobile
 * money. Tiles show portions left, live; clicking (or 1–6) adds one. The
 * summary has × on each item (fix 5). The payment method is a toggle and the
 * main button names it (F9). Enter charges and prints; Esc goes back to C1.
 */
export function C4Walkup({
  today,
  onBack,
  onPaid,
}: {
  /** Loaded by the counter while C1 shows, so 1–6 work the moment F2 opens this. */
  today: ReturnType<typeof useMenuToday>;
  onBack(): void;
  onPaid(receipt: ChargeReceipt): void;
}) {
  const { menu, error: menuError, reload } = today;
  const [lines, setLines] = useState<Line[]>([]);
  const [method, setMethod] = useState<Method>("cash");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  /** The order and its button, for the phone's jump bar. */
  const summary = useRef<HTMLElement>(null);

  const items = menu
    ? MENU_CATEGORIES.flatMap((c) => menu.items.filter((i) => i.category === c))
    : [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const qtyOf = (id: string) => lines.find((l) => l.itemId === id)?.qty ?? 0;
  const canAdd = (i: MenuTodayItem) => !i.soldOut && qtyOf(i.id) < i.left;
  const total = lines.reduce((s, l) => s + l.qty * (byId.get(l.itemId)?.pricePesewas ?? 0), 0);

  function add(i: MenuTodayItem) {
    if (!canAdd(i)) return;
    setError(null);
    setLines((ls) =>
      ls.some((l) => l.itemId === i.id)
        ? ls.map((l) => (l.itemId === i.id ? { ...l, qty: l.qty + 1 } : l))
        : [...ls, { itemId: i.id, qty: 1 }],
    );
  }
  const less = (id: string) =>
    setLines((ls) =>
      ls.flatMap((l) => (l.itemId !== id ? [l] : l.qty > 1 ? [{ ...l, qty: l.qty - 1 }] : [])),
    );
  const remove = (id: string) => setLines((ls) => ls.filter((l) => l.itemId !== id));

  async function charge() {
    if (busyRef.current || lines.length === 0) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ receipt: ChargeReceipt }>("/counter/walkup", {
        method: "POST",
        body: JSON.stringify({ items: lines, paymentMethod: method }),
      });
      onPaid(r.receipt);
    } catch (e) {
      busyRef.current = false;
      setBusy(false);
      if (e instanceof ApiError && e.code === "sold_out") {
        const name = byId.get(String(e.body.itemId))?.name ?? "A dish";
        const left = Number(e.body.left ?? 0);
        reload();
        return setError(
          left > 0
            ? `Only ${left} ${name} left. Take some off, then charge again. Nothing has been charged.`
            : `${name} just sold out. Take it off, then charge again. Nothing has been charged.`,
        );
      }
      if (e instanceof ApiError && e.code === "unknown_item") {
        reload();
        return setError("A dish is no longer on the menu. Take it off and try again.");
      }
      setError("The charge didn't go through. Nothing has been charged. Press Enter to try again.");
    }
  }

  useKeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape" && !busyRef.current) {
      e.preventDefault();
      onBack();
    } else if (e.key === "Enter") {
      // Don't let Enter also "click" a focused tile: Enter only ever charges.
      e.preventDefault();
      void charge();
    } else if (/^[1-6]$/.test(e.key)) {
      const i = items[Number(e.key) - 1];
      if (i) {
        e.preventDefault();
        add(i);
      }
    } else if (e.key === "c" || e.key === "C") setMethod("cash");
    else if (e.key === "m" || e.key === "M") setMethod("momo");
  });

  return (
    <main className="screen-desk">
      <header className="bar">
        <h1 className="font-display text-bar font-bold">Walk-up order</h1>
        <Chip tone="info">Cash or mobile money · not in the queue</Chip>
      </header>

      <div className="grid flex-1 grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_380px]">
        <section aria-label="Dishes" className="flex flex-col gap-4">
          {menuError && (
            <p role="alert" className="text-body text-warn">
              Couldn't load today's menu.{" "}
              <button className="underline" onClick={reload}>
                Try again
              </button>
            </p>
          )}
          {!menu && !menuError && <p className="text-muted">Loading today's menu…</p>}
          {menu?.items.length === 0 && (
            <p className="text-muted">
              No dishes on today's menu yet. The kitchen adds them on K1.
            </p>
          )}
          {MENU_CATEGORIES.map((c) => {
            const inSection = items.filter((i) => i.category === c);
            if (inSection.length === 0) return null;
            return (
              <div key={c} className="flex flex-col gap-2">
                <h2 className="text-caption font-semibold uppercase tracking-wide text-muted">
                  {CATEGORY_LABEL[c]}
                </h2>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
                  {inSection.map((i) => {
                    const n = items.indexOf(i) + 1;
                    const qty = qtyOf(i.id);
                    return (
                      <li key={i.id}>
                        <DishTile
                          item={i}
                          left={i.left - qty}
                          badge={qty > 0 ? `×${qty}` : undefined}
                          shortcut={n <= SHORTCUTS ? n : undefined}
                          disabled={!canAdd(i)}
                          onClick={() => add(i)}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </section>

        <aside
          ref={summary}
          tabIndex={-1}
          className="card flex scroll-mt-4 flex-col gap-3 focus:outline-none lg:sticky lg:top-4"
          aria-label="Summary"
        >
          <h2 className="text-bar font-bold">Summary</h2>
          {lines.length === 0 ? (
            <p className="text-caption text-muted">
              Tap a dish (or press 1–{SHORTCUTS}) to add it. Tap again for more.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {lines.map((l) => {
                const i = byId.get(l.itemId);
                const name = i?.name ?? l.itemId;
                return (
                  <li key={l.itemId} className="flex items-center gap-2">
                    <span className="flex-1">
                      {name} ×{l.qty}
                    </span>
                    <span>{formatGhs(l.qty * (i?.pricePesewas ?? 0))}</span>
                    <button
                      onClick={() => less(l.itemId)}
                      aria-label={`One less ${name}`}
                      className="grid size-11 shrink-0 place-items-center rounded-button border-[1.5px] lg:size-8 border-line-strong font-bold focus-visible:outline-2 focus-visible:outline-info"
                    >
                      −
                    </button>
                    <button
                      onClick={() => remove(l.itemId)}
                      aria-label={`Remove ${name}`}
                      className="grid size-11 shrink-0 place-items-center rounded-button border-[1.5px] lg:size-8 border-warn font-bold text-warn focus-visible:outline-2 focus-visible:outline-info"
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex justify-between border-t border-line pt-2 font-bold">
            <span>Total</span>
            <span>{formatGhs(total)}</span>
          </div>

          <div className="flex flex-col gap-1">
            <p id="method-label" className="text-caption text-muted">
              Payment
            </p>
            <div
              role="radiogroup"
              aria-labelledby="method-label"
              className="grid grid-cols-2 gap-2"
            >
              {(["cash", "momo"] as const).map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={`min-h-11 whitespace-nowrap rounded-button border-[1.5px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-info ${
                    method === m
                      ? "border-ink bg-ink text-on-dark"
                      : "border-line-strong bg-surface"
                  }`}
                >
                  {method === m ? "✓ " : ""}
                  {m === "cash" ? "Cash (C)" : "Mobile money (M)"}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-body font-semibold text-warn">
              {error}
            </p>
          )}

          <Button full onClick={charge} disabled={lines.length === 0 || busy} aria-busy={busy}>
            {busy ? "Charging…" : `Charge ${formatGhs(total)} by ${METHOD_LABEL[method]} ↵`}
          </Button>
          <Button full variant="secondary" onClick={onBack} disabled={busy}>
            Back (Esc)
          </Button>
        </aside>
      </div>
      <JumpToSummary
        portions={lines.reduce((n, l) => n + l.qty, 0)}
        totalPesewas={total}
        label="Charge"
        target={summary}
      />
    </main>
  );
}

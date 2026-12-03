import {
  MAX_PER_ITEM,
  MENU_CATEGORIES,
  formatGhs,
  formatPin,
  type CounterOrder,
  type MenuTodayItem,
  type OrderLine,
} from "@hungerbytes/core";
import { useRef, useState } from "react";
import { ApiError, api } from "../../lib/api";
import { useKeys } from "../../lib/keys";
import type { useMenuToday } from "../../lib/menu";
import { Button, Chip } from "../../ui";
import { CATEGORY_LABEL } from "../../ui/food/FoodImage";
import type { FindError } from "./C1Find";
import { goneError } from "./C2Check";
import { DishTile } from "./DishTile";
import { JumpToSummary } from "./JumpToSummary";

/** Number keys 1–6 add a portion of one of the first six dishes, as on C4. */
const SHORTCUTS = 6;

/**
 * C2 · Edit order (F4 on C2): the student at the desk wants to add or change
 * something: a second chicken thigh, another ball of fufu, a water. Click a
 * dish (or 1–6) to add a portion; − and × on the order take them off, as on
 * C4. Enter saves: the portions are taken or given back at
 * once and the student's phone shows the new items. Esc goes back unchanged.
 * Nothing is charged here; C2 charges the new total, and any shortfall can be
 * paid by cash or MoMo there.
 */
export function C2Edit({
  order,
  today,
  onCancel,
  onSaved,
  onGone,
}: {
  order: CounterOrder;
  today: ReturnType<typeof useMenuToday>;
  onCancel(): void;
  onSaved(order: CounterOrder): void;
  onGone(error: FindError): void;
}) {
  const { menu, error: menuError, reload } = today;
  /** Portions the order holds now; going back up to these needs no stock. */
  const heldQty = (id: string) => order.items.find((i) => i.itemId === id)?.qty ?? 0;
  const [lines, setLines] = useState<OrderLine[]>(() =>
    order.items.map((i) => ({ itemId: i.itemId, qty: i.qty })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  /** The order and its button, for the phone's jump bar. */
  const summary = useRef<HTMLElement>(null);

  const dishes = menu
    ? MENU_CATEGORIES.flatMap((c) => menu.items.filter((i) => i.category === c))
    : [];
  const byId = new Map(dishes.map((i) => [i.id, i]));
  const qtyOf = (id: string) => lines.find((l) => l.itemId === id)?.qty ?? 0;
  /** What would be left once this edit is saved. */
  const leftAfter = (i: MenuTodayItem) => i.left + heldQty(i.id) - qtyOf(i.id);
  /** One more portion: back up to what the order held, or from what is left. */
  const canAdd = (i: MenuTodayItem) =>
    qtyOf(i.id) < MAX_PER_ITEM && (qtyOf(i.id) < heldQty(i.id) || (!i.soldOut && leftAfter(i) > 0));
  const rows = lines.map((l) => {
    const kept = order.items.find((i) => i.itemId === l.itemId);
    // A dish already in the order keeps the price it was ordered at.
    return {
      ...l,
      name: kept?.name ?? byId.get(l.itemId)?.name ?? l.itemId,
      price: kept?.pricePesewas ?? byId.get(l.itemId)?.pricePesewas ?? 0,
    };
  });
  const total = rows.reduce((s, r) => s + r.qty * r.price, 0);
  const short = Math.max(0, total - order.balancePesewas);
  const changed =
    lines.length !== order.items.length || lines.some((l) => l.qty !== heldQty(l.itemId));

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
  const takeOff = (id: string) => setLines((ls) => ls.filter((l) => l.itemId !== id));

  async function save() {
    if (busyRef.current || lines.length === 0) return;
    if (!changed) return onCancel();
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ order: CounterOrder }>(`/counter/orders/${order.id}/items`, {
        method: "PUT",
        body: JSON.stringify({ items: lines }),
      });
      onSaved(r.order);
    } catch (e) {
      busyRef.current = false;
      setBusy(false);
      const gone = goneError(e, order.pin);
      if (gone) return onGone(gone);
      if (e instanceof ApiError && e.code === "sold_out") {
        reload();
        const name = byId.get(String(e.body.itemId))?.name ?? "A dish";
        return setError(`${name} just sold out. Take it off, then save again.`);
      }
      if (e instanceof ApiError && e.code === "unknown_item") {
        reload();
        return setError("A dish is no longer on the menu. Take it off and save again.");
      }
      setError("The change didn't go through. The order is as it was. Press Enter to try again.");
    }
  }

  useKeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape" && !busyRef.current) {
      e.preventDefault();
      onCancel();
    } else if (e.key === "Enter") {
      // Enter only ever saves, never "clicks" a focused tile.
      e.preventDefault();
      void save();
    } else if (/^[1-6]$/.test(e.key)) {
      const i = dishes[Number(e.key) - 1];
      if (i) {
        e.preventDefault();
        add(i);
      }
    }
  });

  return (
    <main className="screen-desk">
      <header className="bar">
        <h1 className="font-display text-bar font-bold">
          Edit order #{order.ticket} · PIN {formatPin(order.pin)}
        </h1>
        <Chip tone="info">{order.student.name}</Chip>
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
          {MENU_CATEGORIES.map((c) => {
            const inSection = dishes.filter((i) => i.category === c);
            if (inSection.length === 0) return null;
            return (
              <div key={c} className="flex flex-col gap-2">
                <h2 className="text-caption font-semibold uppercase tracking-wide text-muted">
                  {CATEGORY_LABEL[c]}
                </h2>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
                  {inSection.map((i) => {
                    const n = dishes.indexOf(i) + 1;
                    const qty = qtyOf(i.id);
                    return (
                      <li key={i.id}>
                        <DishTile
                          item={i}
                          left={Math.max(0, leftAfter(i))}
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
          aria-label="Order"
        >
          <h2 className="text-bar font-bold">Order</h2>
          {rows.length === 0 ? (
            <p className="text-caption text-warn">
              Keep at least one item. To cancel, the student cancels on their phone.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {rows.map((r) => (
                <li key={r.itemId} className="flex items-center gap-2">
                  <span className="flex-1">
                    {r.name} ×{r.qty}
                    {r.qty > heldQty(r.itemId) && (
                      <span className="text-good">
                        {" "}
                        · {heldQty(r.itemId) ? `+${r.qty - heldQty(r.itemId)}` : "new"}
                      </span>
                    )}
                  </span>
                  <span>{formatGhs(r.qty * r.price)}</span>
                  <button
                    onClick={() => less(r.itemId)}
                    aria-label={`One less ${r.name}`}
                    className="grid size-11 shrink-0 place-items-center rounded-button border-[1.5px] lg:size-8 border-line-strong font-bold focus-visible:outline-2 focus-visible:outline-info"
                  >
                    −
                  </button>
                  <button
                    onClick={() => takeOff(r.itemId)}
                    aria-label={`Take off ${r.name}`}
                    className="grid size-11 shrink-0 place-items-center rounded-button border-[1.5px] lg:size-8 border-warn font-bold text-warn focus-visible:outline-2 focus-visible:outline-info"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-between border-t border-line pt-2 font-bold">
            <span>New total</span>
            <span>{formatGhs(total)}</span>
          </div>
          <p className={`text-caption ${short > 0 ? "font-semibold text-warn" : "text-muted"}`}>
            Meal Plan {formatGhs(order.balancePesewas)}
            {short > 0
              ? ` · ${formatGhs(short)} short: take it by cash or MoMo when charging.`
              : " · enough ✓"}
          </p>

          {error && (
            <p role="alert" className="text-body font-semibold text-warn">
              {error}
            </p>
          )}
          <p className="text-caption text-muted">
            Tap a dish (or press 1–{SHORTCUTS}) to add a portion. Nothing is charged yet.
          </p>
          <div className="flex gap-3">
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              Back (Esc)
            </Button>
            <Button
              className="flex-1"
              onClick={save}
              disabled={lines.length === 0 || busy}
              aria-busy={busy}
            >
              {busy ? "Saving…" : changed ? "Save changes ↵" : "No changes ↵"}
            </Button>
          </div>
        </aside>
      </div>
      <JumpToSummary
        portions={rows.reduce((n, r) => n + r.qty, 0)}
        totalPesewas={total}
        label="Save"
        target={summary}
      />
    </main>
  );
}

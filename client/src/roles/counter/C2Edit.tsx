import {
  MENU_CATEGORIES,
  formatGhs,
  formatPin,
  type CounterOrder,
  type MenuTodayItem,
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

/** Number keys 1–6 add or take off one of the first six dishes, as on C4. */
const SHORTCUTS = 6;

/**
 * C2 · Edit order (F4 on C2): the student at the desk wants to add or change
 * something. Click a dish (or 1–6) to put it in or take it out; one portion
 * each, as on the phone. Enter saves: the portions are taken or given back at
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
  const held = new Set(order.items.map((i) => i.itemId));
  const [ids, setIds] = useState<string[]>(() => order.items.map((i) => i.itemId));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const dishes = menu
    ? MENU_CATEGORIES.flatMap((c) => menu.items.filter((i) => i.category === c))
    : [];
  const byId = new Map(dishes.map((i) => [i.id, i]));
  const inOrder = (id: string) => ids.includes(id);
  /** A dish already in the order holds its portion, even if it has since sold out. */
  const canAdd = (i: MenuTodayItem) => held.has(i.id) || (!i.soldOut && i.left > 0);
  const lines = ids.map((id) => {
    const kept = order.items.find((i) => i.itemId === id);
    // A dish already in the order keeps the price it was ordered at.
    return {
      id,
      name: kept?.name ?? byId.get(id)?.name ?? id,
      price: kept?.pricePesewas ?? byId.get(id)?.pricePesewas ?? 0,
    };
  });
  const total = lines.reduce((s, l) => s + l.price, 0);
  const short = Math.max(0, total - order.balancePesewas);
  const changed = ids.length !== held.size || ids.some((id) => !held.has(id));

  function toggle(i: MenuTodayItem) {
    setError(null);
    if (inOrder(i.id)) setIds((xs) => xs.filter((x) => x !== i.id));
    else if (canAdd(i)) setIds((xs) => [...xs, i.id]);
  }
  const takeOff = (id: string) => setIds((xs) => xs.filter((x) => x !== id));

  async function save() {
    if (busyRef.current || ids.length === 0) return;
    if (!changed) return onCancel();
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ order: CounterOrder }>(`/counter/orders/${order.id}/items`, {
        method: "PUT",
        body: JSON.stringify({ itemIds: ids }),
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
        toggle(i);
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

      <div className="grid flex-1 grid-cols-[1fr_380px] items-start gap-5">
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
                    const isIn = inOrder(i.id);
                    // What would be left once this edit is saved.
                    const left = i.left + (held.has(i.id) ? 1 : 0) - (isIn ? 1 : 0);
                    return (
                      <li key={i.id}>
                        <DishTile
                          item={i}
                          left={Math.max(0, left)}
                          badge={isIn ? "✓" : undefined}
                          pressed={isIn}
                          shortcut={n <= SHORTCUTS ? n : undefined}
                          disabled={!isIn && !canAdd(i)}
                          onClick={() => toggle(i)}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </section>

        <aside className="card sticky top-4 flex flex-col gap-3" aria-label="Order">
          <h2 className="text-bar font-bold">Order</h2>
          {lines.length === 0 ? (
            <p className="text-caption text-warn">
              Keep at least one item. To cancel, the student cancels on their phone.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {lines.map((l) => (
                <li key={l.id} className="flex items-center gap-2">
                  <span className="flex-1">
                    {l.name} ×1{!held.has(l.id) && <span className="text-good"> · new</span>}
                  </span>
                  <span>{formatGhs(l.price)}</span>
                  <button
                    onClick={() => takeOff(l.id)}
                    aria-label={`Take off ${l.name}`}
                    className="grid size-8 place-items-center rounded-button border-[1.5px] border-warn font-bold text-warn focus-visible:outline-2 focus-visible:outline-info"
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
            Click a dish or press 1–{SHORTCUTS} to add it or take it off. Nothing is charged yet.
          </p>
          <div className="flex gap-3">
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              Back (Esc)
            </Button>
            <Button
              className="flex-1"
              onClick={save}
              disabled={ids.length === 0 || busy}
              aria-busy={busy}
            >
              {busy ? "Saving…" : changed ? "Save changes ↵" : "No changes ↵"}
            </Button>
          </div>
        </aside>
      </div>
    </main>
  );
}

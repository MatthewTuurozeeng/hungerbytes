import { MENU_CATEGORIES, isLow, type KitchenItem, type StockActionBody } from "@hungerbytes/core";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, api } from "../../lib/api";
import { useLive } from "../../lib/live";
import { uploadPhoto } from "../../lib/photo";
import { Button, Chip } from "../../ui";
import { CATEGORY_LABEL, FoodImage } from "../../ui/food/FoodImage";
import { StaffBar } from "../../ui/StaffBar";
import { AddDish } from "./AddDish";

const PAN = 20;
const UNDO_SHOWN_MS = 15_000;

/** What the Undo bar says about the last change made on this tablet. */
function describe(name: string, action: StockActionBody): string {
  switch (action.action) {
    case "add":
      return `${name} +${action.amount}`;
    case "remove":
      return `${name} −${action.amount}`;
    case "set":
      return `${name} set to ${action.count}`;
    default:
      return `${name} marked sold out`;
  }
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "none_left") return "There are no portions left to take off.";
    if (err.code === "nothing_to_undo") return "That change was already undone.";
    if (err.status === 401) return "You were signed out. Log in again.";
  }
  return "That didn't save. Check the connection and try again.";
}

/**
 * K1 · Kitchen stock. +20 for a new pan, tap the count to type an exact number,
 * −1, Sold out (kept apart from +20), and Undo (fix 11). "Low" at 5 or fewer
 * (fix 12). Every change goes through Hallmark and reaches every screen at once.
 * The kitchen also adds new dishes, and taps a dish's picture to take its photo.
 */
export function K1Stock() {
  const [items, setItems] = useState<KitchenItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [lastChange, setLastChange] = useState<{ itemId: string; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ items: KitchenItem[] }>("/kitchen/stock")
      .then((r) => setItems(r.items))
      .catch((e: unknown) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  // Orders, cancels and other tablets change counts too; another tablet may add a dish.
  useLive((m) => {
    if (m.t === "menu") return load();
    if (m.t !== "stock") return;
    setItems(
      (prev) =>
        prev?.map((i) => {
          const s = m.items.find((x) => x.id === i.id);
          return s
            ? { ...i, left: s.left, soldOut: s.soldOut, canUndo: i.canUndo || s.soldOut }
            : i;
        }) ?? prev,
    );
  });

  useEffect(() => {
    if (!lastChange) return;
    const t = setTimeout(() => setLastChange(null), UNDO_SHOWN_MS);
    return () => clearTimeout(t);
  }, [lastChange]);

  async function act(item: KitchenItem, action: StockActionBody) {
    setError(null);
    try {
      const r = await api<{ items: KitchenItem[] }>(`/kitchen/stock/${item.id}`, {
        method: "POST",
        body: JSON.stringify(action),
      });
      setItems(r.items);
      setLastChange(
        action.action === "undo" ? null : { itemId: item.id, text: describe(item.name, action) },
      );
      return true;
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.code === "nothing_to_undo") load();
      return false;
    }
  }

  async function photo(item: KitchenItem, file: File) {
    setError(null);
    setDone(null);
    try {
      const r = await uploadPhoto<{ items: KitchenItem[] }>(item.id, file);
      setItems(r.items);
      setDone(`New photo for ${item.name} is on the menu.`);
    } catch {
      setError(`The photo of ${item.name} didn't upload. Try again, or try another photo.`);
    }
  }

  const undoTarget = lastChange && items?.find((i) => i.id === lastChange.itemId);

  return (
    <main className="screen-tablet pb-28">
      <StaffBar title="Kitchen stock" />

      {error && (
        <p
          role="alert"
          className="rounded-card border-[1.5px] border-warn bg-warn-tint p-3 text-body text-warn"
        >
          {error}
        </p>
      )}
      {!items && !error && (
        <p role="status" className="text-muted">
          Loading…
        </p>
      )}
      {items?.length === 0 && <p className="text-muted">No dishes on the menu today.</p>}

      <div className="flex items-center justify-between gap-3">
        <p className="text-caption text-muted">Tap a picture to take or choose its photo.</p>
        {!adding && (
          <Button
            variant="secondary"
            onClick={() => {
              setDone(null);
              setAdding(true);
            }}
          >
            + Add a dish
          </Button>
        )}
      </div>
      {done && (
        <p
          role="status"
          className="rounded-card bg-good-tint p-3 text-body font-semibold text-good"
        >
          {done}
        </p>
      )}
      {adding && (
        <AddDish
          onCancel={() => setAdding(false)}
          onAdded={(name, next) => {
            setItems(next);
            setAdding(false);
            setDone(`${name} is on the menu.`);
          }}
        />
      )}

      {MENU_CATEGORIES.map((category) => {
        const inSection = items?.filter((i) => i.category === category) ?? [];
        if (inSection.length === 0) return null;
        return (
          <section
            key={category}
            aria-labelledby={`k1-${category}`}
            className="flex flex-col gap-3"
          >
            <h2 id={`k1-${category}`} className="pt-2 font-display text-bar font-bold">
              {CATEGORY_LABEL[category]}
            </h2>
            <ul className="flex flex-col gap-3" aria-label={CATEGORY_LABEL[category]}>
              {inSection.map((item) => (
                <li key={item.id}>
                  {item.soldOut ? (
                    <div className="flex min-h-[72px] items-center gap-3 rounded-card border-[1.5px] border-line bg-disabled px-4 py-3">
                      <PhotoButton item={item} onPhoto={(f) => photo(item, f)} />
                      <p className="flex-1 text-body font-semibold">{item.name}</p>
                      <span className="text-body font-semibold text-warn">Sold out</span>
                      <Button
                        variant="secondary"
                        aria-label={`Undo sold out for ${item.name}`}
                        onClick={() => act(item, { action: "undo" })}
                      >
                        Undo
                      </Button>
                    </div>
                  ) : (
                    <StockRow
                      item={item}
                      editing={editing === item.id}
                      onEdit={(on) => setEditing(on ? item.id : null)}
                      onAction={(a) => act(item, a)}
                      onPhoto={(f) => photo(item, f)}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <p className="text-caption text-muted">
        Portions go down with each order and come back when orders are cancelled or expire.
      </p>

      {lastChange && undoTarget && (
        <div role="status" className="fixed inset-x-0 bottom-0 z-40 flex justify-center p-4">
          <div className="card flex items-center gap-4 shadow">
            <span className="text-body">{lastChange.text}</span>
            <Button
              variant="secondary"
              onClick={() => act(undoTarget, { action: "undo" })}
              aria-label={`Undo: ${lastChange.text}`}
            >
              Undo
            </Button>
          </div>
        </div>
      )}
    </main>
  );
}

/**
 * The dish's picture, which opens the camera or the photo library. The photo is
 * cropped square and made small on the tablet before it is sent.
 */
function PhotoButton({ item, onPhoto }: { item: KitchenItem; onPhoto(file: File): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <label
      className={`relative cursor-pointer rounded-[12px] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-info ${busy ? "opacity-60" : ""}`}
      title={`Photo of ${item.name}`}
    >
      <FoodImage
        id={item.id}
        name={item.name}
        category={item.category}
        imageUrl={item.imageUrl}
        className="size-12"
      />
      <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-ink text-[11px] text-on-dark">
        {busy ? (
          "…"
        ) : (
          <svg
            viewBox="0 0 24 24"
            className="size-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            aria-hidden
          >
            <path d="M4 8h3l2-3h6l2 3h3v11H4Z" strokeLinejoin="round" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
        )}
      </span>
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label={`Change the photo of ${item.name}`}
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          await onPhoto(file);
          setBusy(false);
        }}
      />
    </label>
  );
}

function StockRow({
  item,
  editing,
  onEdit,
  onAction,
  onPhoto,
}: {
  item: KitchenItem;
  editing: boolean;
  onEdit(on: boolean): void;
  onAction(a: StockActionBody): Promise<boolean>;
  onPhoto(file: File): Promise<void>;
}) {
  const [draft, setDraft] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    const count = Number(draft);
    if (draft === "" || !Number.isInteger(count) || count < 0 || count > 1000) return;
    if (await onAction({ action: "set", count })) onEdit(false);
  }

  return (
    <div className="flex min-h-[72px] flex-wrap items-center gap-3 rounded-card border-[1.5px] border-line bg-surface px-4 py-3">
      <PhotoButton item={item} onPhoto={onPhoto} />
      <p className="flex flex-1 items-center gap-2 text-body font-semibold">
        {item.name}
        {isLow(item) && <Chip tone="warn">Low</Chip>}
      </p>

      {editing ? (
        <form onSubmit={save} className="flex items-center gap-2">
          <input
            autoFocus
            type="number"
            inputMode="numeric"
            min={0}
            max={1000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && onEdit(false)}
            aria-label={`Portions left of ${item.name}`}
            className="h-11 w-20 rounded-button border-[1.5px] border-line-strong px-3 text-body font-semibold focus-visible:outline-2 focus-visible:outline-info"
          />
          <Button type="submit">Save</Button>
          <Button type="button" variant="secondary" onClick={() => onEdit(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <>
          {/* Tap the count to type an exact number. */}
          <button
            onClick={() => {
              setDraft(String(item.left));
              onEdit(true);
            }}
            aria-label={`${item.left} left of ${item.name}. Change the count`}
            className="min-h-11 rounded-button px-2 text-body font-semibold text-info underline decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-info"
          >
            {item.left} left
          </button>
          <Button
            variant="secondary"
            disabled={item.left === 0}
            aria-label={`Take one portion off ${item.name}`}
            onClick={() => onAction({ action: "remove", amount: 1 })}
          >
            −1
          </Button>
          <Button
            variant="green"
            aria-label={`Add a pan of ${PAN} to ${item.name}`}
            onClick={() => onAction({ action: "add", amount: PAN })}
          >
            +{PAN}
          </Button>
          {/* Kept well apart from +20 so a rushed tap does not hit it (fix 11). */}
          <Button
            variant="secondary"
            className="ml-6"
            aria-label={`Mark ${item.name} sold out`}
            onClick={() => onAction({ action: "soldOut" })}
          >
            Sold out
          </Button>
        </>
      )}
    </div>
  );
}

import { MENU_CATEGORIES, type AdminMenuItem, type AdminMenuPatchBody } from "@hungerbytes/core";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useLive } from "../../lib/live";
import { uploadPhoto } from "../../lib/photo";
import { Button, Chip } from "../../ui";
import { CATEGORY_LABEL } from "../../ui/food/FoodImage";
import { PhotoButton } from "../../ui/food/PhotoButton";
import { AddDish, toPesewas } from "../kitchen/AddDish";

const field =
  "h-10 rounded-button border-[1.5px] border-line-strong bg-surface px-2 text-body font-bold focus-visible:outline-2 focus-visible:outline-info";

/**
 * A1 · Menu management: add a dish (with its photo, like the kitchen; on sale
 * today or turned off), change a price or a photo, turn a dish on or off, and
 * set the portions each day starts with.
 * Every change reaches students' menus at once.
 */
export function A1Menu() {
  const [items, setItems] = useState<AdminMenuItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    api<{ items: AdminMenuItem[] }>("/admin/menu")
      .then((r) => setItems(r.items))
      .catch(() => setError("Couldn't load the menu. Reload the page to try again."));
  }, []);
  useEffect(load, [load]);
  // The kitchen may add a dish or a photo meanwhile.
  useLive((m) => {
    if (m.t === "menu") load();
  });

  async function change(item: AdminMenuItem, patch: AdminMenuPatchBody, message: string) {
    setError(null);
    setDone(null);
    try {
      const r = await api<{ items: AdminMenuItem[] }>(`/admin/menu/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setItems(r.items);
      setDone(message);
      return true;
    } catch {
      setError(`${item.name} didn't save. Check the connection and try again.`);
      return false;
    }
  }

  async function photo(item: AdminMenuItem, file: File) {
    setError(null);
    setDone(null);
    try {
      const r = await uploadPhoto<{ items: AdminMenuItem[] }>(`/admin/menu/${item.id}/photo`, file);
      setItems(r.items);
      setDone(`New photo for ${item.name} saved.`);
    } catch {
      setError(`The photo of ${item.name} didn't upload. Try again, or try another photo.`);
    }
  }

  return (
    <section aria-labelledby="a1-menu" className="card flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="a1-menu" className="font-display text-bar font-bold">
          Menu
        </h2>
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
      <p className="text-caption text-muted">
        A new price is for new orders. Starting portions apply from tomorrow; the kitchen sets
        today's count. A dish that is off is not on the menu until you turn it on.
      </p>

      {adding && (
        <AddDish
          admin
          onCancel={() => setAdding(false)}
          onAdded={(name, _items, onSale) => {
            setAdding(false);
            setDone(
              onSale ? `${name} is on the menu.` : `${name} is added, off. Turn it on when ready.`,
            );
            load();
          }}
        />
      )}
      {error && (
        <p role="alert" className="text-body font-semibold text-warn">
          {error}
        </p>
      )}
      {done && (
        <p
          role="status"
          className="rounded-card bg-good-tint p-3 text-body font-semibold text-good"
        >
          {done}
        </p>
      )}
      {!items && !error && <p className="text-muted">Loading…</p>}

      {MENU_CATEGORIES.map((category) => {
        const inSection = items?.filter((i) => i.category === category) ?? [];
        if (inSection.length === 0) return null;
        return (
          <div key={category} className="flex flex-col gap-2">
            <h3 className="text-caption font-semibold uppercase tracking-wide text-muted">
              {CATEGORY_LABEL[category]}
            </h3>
            <ul className="flex flex-col gap-2" aria-label={CATEGORY_LABEL[category]}>
              {inSection.map((item) => (
                <DishRow
                  key={item.id}
                  item={item}
                  onChange={(p, m) => change(item, p, m)}
                  onPhoto={(f) => photo(item, f)}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

function DishRow({
  item,
  onChange,
  onPhoto,
}: {
  item: AdminMenuItem;
  onChange(patch: AdminMenuPatchBody, message: string): Promise<boolean>;
  onPhoto(file: File): Promise<void>;
}) {
  const shown = (item.pricePesewas / 100).toFixed(2);
  const [price, setPrice] = useState(shown);
  const [portions, setPortions] = useState(String(item.startingPortions));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // When the saved values change (this row or another screen), show them. A new
  // photo or a change to another dish leaves what is being typed here alone.
  const [seen, setSeen] = useState(item);
  if (seen.pricePesewas !== item.pricePesewas || seen.startingPortions !== item.startingPortions) {
    setSeen(item);
    setPrice(shown);
    setPortions(String(item.startingPortions));
  }

  const edited = price !== shown || portions !== String(item.startingPortions);

  async function save() {
    const pricePesewas = toPesewas(price);
    const startingPortions = Number(portions);
    if (pricePesewas === null || pricePesewas < 50) {
      return setProblem("Type a price of at least 0.50, e.g. 15 or 12.50.");
    }
    if (portions === "" || startingPortions > 1000) {
      return setProblem("Starting portions is a whole number from 0 to 1000.");
    }
    setProblem(null);
    setBusy(true);
    if (await onChange({ pricePesewas, startingPortions }, `${item.name} saved.`)) {
      setPrice((pricePesewas / 100).toFixed(2));
      setPortions(String(startingPortions));
    }
    setBusy(false);
  }

  async function toggle() {
    setBusy(true);
    await onChange(
      { active: !item.active },
      item.active ? `${item.name} is off the menu.` : `${item.name} is back on the menu.`,
    );
    setBusy(false);
  }

  return (
    <li
      aria-label={item.name}
      className={`flex flex-wrap items-center gap-3 rounded-card border-[1.5px] border-line p-2 ${
        item.active ? "bg-surface" : "bg-disabled"
      }`}
    >
      <span className={`flex ${item.active ? "" : "opacity-50"}`}>
        <PhotoButton item={item} onPhoto={onPhoto} />
      </span>
      <div className="flex min-w-32 flex-1 flex-col">
        <span className="text-body font-semibold">{item.name}</span>
        {!item.active && (
          <span>
            <Chip tone="warn">Off</Chip>
          </span>
        )}
      </div>
      <label className="flex items-center gap-1 text-caption text-muted">
        GH₵
        <input
          inputMode="decimal"
          aria-label={`Price of ${item.name}, GH₵`}
          value={price}
          onChange={(e) => {
            setPrice(e.target.value);
            setProblem(null);
          }}
          className={`${field} w-20 text-right`}
        />
      </label>
      <label className="flex items-center gap-1 text-caption text-muted">
        <input
          inputMode="numeric"
          aria-label={`Starting portions of ${item.name}`}
          value={portions}
          onChange={(e) => {
            setPortions(e.target.value.replace(/\D/g, ""));
            setProblem(null);
          }}
          className={`${field} w-16 text-center`}
        />
        a day
      </label>
      {edited ? (
        <Button onClick={save} disabled={busy} aria-label={`Save ${item.name}`}>
          Save
        </Button>
      ) : (
        <button
          role="switch"
          aria-checked={item.active}
          aria-label={`${item.name} on the menu`}
          onClick={toggle}
          disabled={busy}
          className={`min-h-11 min-w-20 rounded-button border-[1.5px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-info disabled:opacity-40 ${
            item.active ? "border-good bg-good-tint text-good" : "border-line-strong bg-surface"
          }`}
        >
          {item.active ? "✓ On" : "Off"}
        </button>
      )}
      {problem && (
        <p role="alert" className="basis-full text-caption font-semibold text-warn">
          {problem}
        </p>
      )}
    </li>
  );
}

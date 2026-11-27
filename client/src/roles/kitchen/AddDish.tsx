import { MENU_CATEGORIES, type KitchenItem, type MenuCategory } from "@hungerbytes/core";
import { useState, type FormEvent } from "react";
import { ApiError, api } from "../../lib/api";
import { uploadPhoto } from "../../lib/photo";
import { Button } from "../../ui";
import { CATEGORY_LABEL } from "../../ui/food/FoodImage";

const inputClass =
  "min-h-11 rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body focus-visible:outline-2 focus-visible:outline-info";

/** "12.50" or "12" → 1250 pesewas; null if it isn't a price. */
export function toPesewas(text: string): number | null {
  const m = /^\s*(\d{1,4})(?:[.,](\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
}

/**
 * K1 · Add a dish or drink. It goes on sale today with the portions given, and
 * appears on every student's menu straight away. A photo is optional; until
 * there is one, the menu shows a drawing.
 */
export function AddDish({
  onAdded,
  onCancel,
}: {
  onAdded(name: string, items: KitchenItem[]): void;
  onCancel(): void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<MenuCategory>("main");
  const [price, setPrice] = useState("");
  const [portions, setPortions] = useState("30");
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const pricePesewas = toPesewas(price);
    const startingPortions = Number(portions);
    if (name.trim().length < 2) return setError("Give the dish a name.");
    if (pricePesewas === null || pricePesewas < 50)
      return setError("Type a price, e.g. 15 or 12.50.");
    if (!Number.isInteger(startingPortions) || startingPortions < 0 || startingPortions > 1000) {
      return setError("Portions is a whole number from 0 to 1000.");
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string; items: KitchenItem[] }>("/kitchen/menu", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          category,
          pricePesewas,
          startingPortions,
        }),
      });
      let items = r.items;
      if (photo) {
        try {
          items = (await uploadPhoto<{ items: KitchenItem[] }>(r.id, photo)).items;
        } catch {
          // The dish is on the menu; only the photo failed. Say so, and keep going.
          setBusy(false);
          onAdded(`${name.trim()} (without its photo: tap its picture to try again)`, items);
          return;
        }
      }
      onAdded(name.trim(), items);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiError && err.status === 400
          ? "Check the name, price and portions."
          : "That didn't save. Check the connection and try again.",
      );
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Add a dish"
      className="card flex flex-col gap-4 border-ink"
    >
      <h2 className="font-display text-bar font-bold">Add a dish</h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">Name</span>
          <input
            autoFocus
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Waakye"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">
            Short description <span className="font-normal text-muted">(optional)</span>
          </span>
          <input
            value={description}
            maxLength={60}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. With gari, spaghetti and egg"
            className={inputClass}
          />
        </label>
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-body font-semibold">Menu section</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {MENU_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={category === c}
              onClick={() => setCategory(c)}
              className={`min-h-11 rounded-button border-[1.5px] px-4 font-bold focus-visible:outline-2 focus-visible:outline-info ${
                category === c ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
              }`}
            >
              {category === c ? "✓ " : ""}
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">Price (GH₵)</span>
          <input
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="15.00"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">Portions today</span>
          <input
            inputMode="numeric"
            value={portions}
            onChange={(e) => setPortions(e.target.value.replace(/\D/g, ""))}
            className={inputClass}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">
            Photo <span className="font-normal text-muted">(optional)</span>
          </span>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-button border-[1.5px] border-line-strong bg-surface px-3 font-bold focus-within:outline-2 focus-within:outline-info">
            <span className="truncate">{photo ? `✓ ${photo.name}` : "Take or choose photo"}</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Photo of the dish"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-body font-semibold text-warn">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "Adding…" : "Add to today's menu"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

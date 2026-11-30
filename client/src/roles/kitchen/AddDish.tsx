import { MENU_CATEGORIES, type KitchenItem, type MenuCategory } from "@hungerbytes/core";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../../lib/api";
import { addDishWithPhoto } from "../../lib/photo";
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
 * appears on every student's menu straight away, with the photo of the food
 * taken here (required, so students always see what they are ordering). The
 * admin (A1) has the same form, and can add a dish turned off for another day.
 */
export function AddDish({
  onAdded,
  onCancel,
  admin = false,
}: {
  onAdded(name: string, items: KitchenItem[], onSale: boolean): void;
  onCancel(): void;
  /** On A1, not K1. */
  admin?: boolean;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<MenuCategory>("main");
  const [price, setPrice] = useState("");
  const [portions, setPortions] = useState("30");
  const [onSale, setOnSale] = useState(true);
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);
  // Free the preview's memory when the form closes.
  useEffect(() => () => void (previewRef.current && URL.revokeObjectURL(previewRef.current)), []);

  function choosePhoto(file: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = file ? URL.createObjectURL(file) : null;
    setPreview(previewRef.current);
    setPhoto(file);
    setError(null);
  }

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
    if (!photo) return setError("Add a photo of the food. Students see it on the menu.");
    setBusy(true);
    setError(null);
    try {
      const r = await addDishWithPhoto<{ id: string; items: KitchenItem[] }>(
        {
          name: name.trim(),
          description: description.trim(),
          category,
          pricePesewas,
          startingPortions,
          ...(admin && { active: onSale }),
        },
        photo,
        admin ? "/admin/menu" : "/kitchen/menu",
      );
      onAdded(name.trim(), r.items, onSale);
    } catch (err) {
      setBusy(false);
      const code = err instanceof Error ? err.message : "";
      if (err instanceof ApiError && code === "name_taken") {
        const taken = String(err.body.name);
        return setError(
          err.body.active
            ? `${taken} is already on the menu.`
            : admin
              ? `${taken} is already in the list, turned off. Turn it on instead of adding it again.`
              : `${taken} is already in the list, turned off. Ask the admin to turn it on.`,
        );
      }
      setError(
        code === "invalid_request"
          ? "Check the name, price and portions."
          : code === "not_a_photo" || code === "photo_too_big" || code === "no_canvas"
            ? "That photo didn't work. Take another or choose a different one."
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

      {admin && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-body font-semibold">On sale</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="On sale">
            {[true, false].map((on) => (
              <button
                key={String(on)}
                type="button"
                role="radio"
                aria-checked={onSale === on}
                onClick={() => setOnSale(on)}
                className={`min-h-11 rounded-button border-[1.5px] px-4 font-bold focus-visible:outline-2 focus-visible:outline-info ${
                  onSale === on ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
                }`}
              >
                {onSale === on ? "✓ " : ""}
                {on ? "Today" : "Not yet (off)"}
              </button>
            ))}
          </div>
        </fieldset>
      )}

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
          <span className="text-body font-semibold">
            {onSale ? "Portions today" : "Portions a day"}
          </span>
          <input
            inputMode="numeric"
            value={portions}
            onChange={(e) => setPortions(e.target.value.replace(/\D/g, ""))}
            className={inputClass}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">Photo of the food</span>
          <label
            className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-button border-[1.5px] px-3 font-bold focus-within:outline-2 focus-within:outline-info ${
              photo ? "border-good bg-good-tint text-good" : "border-line-strong bg-surface"
            }`}
          >
            <span className="truncate">{photo ? `✓ ${photo.name}` : "Take or choose photo"}</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Photo of the dish"
              onChange={(e) => choosePhoto(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
      </div>

      {preview && (
        <div className="flex items-center gap-3">
          <img
            src={preview}
            alt={`Photo for ${name.trim() || "the new dish"}`}
            className="size-[72px] rounded-[12px] object-cover"
          />
          <p className="text-caption text-muted">
            This is how students will see it. Choose another photo to change it.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-body font-semibold text-warn">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "Adding…" : onSale ? "Add to today's menu" : "Add, turned off"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

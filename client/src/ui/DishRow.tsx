// Matches the Figma "Dish row" component (S3 menu, S6 edit order), with a larger picture
// so students see the dish: 72 x 72 photo or illustration. Padding 10px, gap 12px,
// radius 14px, white with 1.5px border; sold-out rows use bg-disabled.
// Name: Body/Strong 15px. Description and price: Caption 13px muted.
import { formatGhs, type MenuCategory } from "@hungerbytes/core";
import { Button } from "./Button";
import { FoodImage } from "./food/FoodImage";

/**
 * "view" shows the dish with no action. "removed" is a dish taken out of an
 * order on S6, greyed with "Removed · Undo" (fix 6). "added" shows a − n +
 * stepper for the portions when `qty` is given (two balls of fufu, three
 * waters); − at 1 takes the dish out. With `onFavourite`, a star keeps the
 * dish in the student's favourites, whatever state it is in (sold out too).
 * `topUpPesewas`: adding it goes past the Meal Plan balance by this much, paid
 * by cash or MoMo at the counter; said under the price, so it's never a surprise.
 */
type State = "view" | "add" | "added" | "remove" | "removed" | "soldout";

export function DishRow({
  id,
  name,
  category,
  description,
  imageUrl,
  pricePesewas,
  state,
  note,
  topUpPesewas = 0,
  onAction,
  qty,
  onLess,
  onMore,
  canMore = true,
  favourite,
  onFavourite,
}: {
  id: string;
  name: string;
  category: MenuCategory;
  description?: string;
  imageUrl: string | null;
  pricePesewas: number;
  state: State;
  /** Extra line under the price, e.g. "Only 3 left". */
  note?: string;
  /** What adding it would add to the top-up (cash or MoMo at the counter); 0 or none if nothing. */
  topUpPesewas?: number;
  onAction?: () => void;
  /** Portions in the order; with onLess/onMore, "added" shows a stepper. */
  qty?: number;
  onLess?: () => void;
  onMore?: () => void;
  /** False when none are left or the most per item is reached. */
  canMore?: boolean;
  /** A favourite of the student's: the star is filled. */
  favourite?: boolean;
  /** Star or unstar; no star without it. */
  onFavourite?: () => void;
}) {
  const soldOut = state === "soldout";
  const removed = state === "removed";
  return (
    <div
      className={`flex min-h-[92px] items-center gap-3 rounded-card border-[1.5px] border-line p-2.5 ${soldOut ? "bg-disabled" : "bg-surface"}`}
    >
      <FoodImage
        id={id}
        name={name}
        category={category}
        imageUrl={imageUrl}
        className={`size-[72px] ${soldOut || removed ? "opacity-50 grayscale" : ""}`}
      />
      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-body font-semibold ${removed ? "text-muted line-through" : ""}`}
        >
          {name}
        </p>
        {description && <p className="truncate text-caption text-muted">{description}</p>}
        <p className="text-caption font-semibold">{formatGhs(pricePesewas)}</p>
        {note && !soldOut && <p className="text-caption font-semibold text-warn">{note}</p>}
        {state === "add" && topUpPesewas > 0 && (
          <p className="text-caption text-muted">
            Over your Meal Plan: +{formatGhs(topUpPesewas)} cash or MoMo
          </p>
        )}
      </div>
      {onFavourite && <FavouriteStar name={name} on={!!favourite} onToggle={onFavourite} />}
      {state === "add" && (
        <Button variant="primary" onClick={onAction}>
          Add
        </Button>
      )}
      {state === "added" &&
        (qty !== undefined && onLess && onMore ? (
          <div role="group" aria-label={`${name} portions`} className="flex items-center gap-1">
            <button
              type="button"
              onClick={onLess}
              aria-label={qty <= 1 ? `Remove ${name}` : `One less ${name}`}
              className={STEP}
            >
              −
            </button>
            <span
              aria-live="polite"
              aria-label={`${qty} in order`}
              className="min-w-7 text-center text-body font-bold text-good"
            >
              {qty}
            </span>
            <button
              type="button"
              onClick={onMore}
              disabled={!canMore}
              aria-label={`One more ${name}`}
              className={STEP}
            >
              +
            </button>
          </div>
        ) : (
          <Button variant="green" onClick={onAction}>
            Added ✓
          </Button>
        ))}
      {state === "remove" && (
        <Button variant="danger" onClick={onAction}>
          Remove
        </Button>
      )}
      {removed && (
        <span className="flex items-center gap-2">
          <span className="text-caption text-muted">Removed ·</span>
          <Button variant="secondary" onClick={onAction} aria-label={`Undo removing ${name}`}>
            Undo
          </Button>
        </span>
      )}
      {soldOut && <span className="text-caption font-semibold text-warn">Sold out</span>}
    </div>
  );
}

const STEP =
  "grid size-11 place-items-center rounded-button border-[1.5px] border-good bg-good-tint text-bar font-bold text-good focus-visible:outline-2 focus-visible:outline-info disabled:opacity-40";

/** ☆ / ★: keep a dish in the student's favourites. 44px to tap; says what it does either way. */
export function FavouriteStar({
  name,
  on,
  onToggle,
}: {
  name: string;
  on: boolean;
  onToggle(): void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      aria-label={`Favourite: ${name}`}
      title={on ? "In your favourites" : "Add to favourites"}
      className="-mx-1 grid size-11 shrink-0 place-items-center rounded-button text-ink focus-visible:outline-2 focus-visible:outline-info"
    >
      <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
        <path
          d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"
          fill={on ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

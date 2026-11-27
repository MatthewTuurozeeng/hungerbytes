// Matches the Figma "Dish row" component (S3 menu, S6 edit order), with a larger picture
// so students see the dish: 72 x 72 photo or illustration. Padding 10px, gap 12px,
// radius 14px, white with 1.5px border; sold-out rows use bg-disabled.
// Name: Body/Strong 15px. Description and price: Caption 13px muted.
import { formatGhs, type MenuCategory } from "@hungerbytes/core";
import { Button } from "./Button";
import { FoodImage } from "./food/FoodImage";

/**
 * "view" shows the dish with no action. "removed" is a dish taken out of an
 * order on S6, greyed with "Removed · Undo" (fix 6).
 */
type State = "view" | "add" | "added" | "remove" | "removed" | "soldout" | "unaffordable";

export function DishRow({
  id,
  name,
  category,
  description,
  imageUrl,
  pricePesewas,
  state,
  note,
  onAction,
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
  onAction?: () => void;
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
        {state === "unaffordable" && <p className="text-caption text-warn">Not enough balance</p>}
      </div>
      {state === "add" && (
        <Button variant="primary" onClick={onAction}>
          Add
        </Button>
      )}
      {state === "added" && (
        <Button variant="green" onClick={onAction}>
          Added ✓
        </Button>
      )}
      {state === "remove" && (
        <Button variant="danger" onClick={onAction}>
          Remove
        </Button>
      )}
      {state === "unaffordable" && (
        <Button variant="primary" disabled>
          Add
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

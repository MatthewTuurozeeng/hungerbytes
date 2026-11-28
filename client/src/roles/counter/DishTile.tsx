import { formatGhs, type MenuTodayItem } from "@hungerbytes/core";
import { FoodImage } from "../../ui/food/FoodImage";

/**
 * A dish on the counter's tile grid (C4 walk-up, C2 edit order): photo, name,
 * price and portions left. `badge` marks it as in the order (×2, ✓); a number
 * key shortcut shows in the corner.
 */
export function DishTile({
  item,
  left,
  badge,
  shortcut,
  disabled,
  pressed,
  onClick,
}: {
  item: MenuTodayItem;
  /** Portions left to show, after what this order holds. */
  left: number;
  badge?: string;
  shortcut?: number;
  disabled: boolean;
  /** For a toggle (C2 edit): whether the dish is in the order. */
  pressed?: boolean;
  onClick(): void;
}) {
  const out = item.soldOut || item.left === 0;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut ? String(shortcut) : undefined}
      className={`relative flex w-full flex-col gap-1 rounded-card border-[1.5px] bg-surface p-2 text-left focus-visible:outline-2 focus-visible:outline-info disabled:opacity-50 ${
        badge ? "border-ink" : "border-line"
      }`}
    >
      <FoodImage
        id={item.id}
        name={item.name}
        category={item.category}
        imageUrl={item.imageUrl}
        className="h-16 w-full"
      />
      <span className="text-body font-semibold leading-tight">{item.name}</span>
      <span className="flex justify-between text-caption">
        <span>{formatGhs(item.pricePesewas)}</span>
        <span className={out && !badge ? "font-semibold text-warn" : "text-muted"}>
          {out && !badge ? "Sold out" : `${left} left`}
        </span>
      </span>
      {shortcut && (
        <kbd
          aria-hidden="true"
          className="absolute left-3 top-3 grid size-6 place-items-center rounded-full bg-ink text-caption font-bold text-on-dark"
        >
          {shortcut}
        </kbd>
      )}
      {badge && (
        <span className="absolute right-3 top-3 rounded-chip bg-good px-2 text-caption font-bold text-on-dark">
          {badge}
        </span>
      )}
    </button>
  );
}

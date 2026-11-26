// Matches the Figma "Dish row" component (S3 menu, S6 edit order).
// 75px tall, padding 10px, gap 10px, radius 14px, white with 1.5px border; sold-out rows use bg-disabled.
// Thumbnail: 44 x 54 plate-coloured tile. Name: Body/Strong 15px. Price: Caption 13px muted.
import { formatGhs } from "@hungerbytes/core";
import { Button } from "./Button";

/**
 * "view" shows the dish with no action. "removed" is a dish taken out of an
 * order on S6, greyed with "Removed · Undo" (fix 6).
 */
type State = "view" | "add" | "added" | "remove" | "removed" | "soldout" | "unaffordable";

export function DishRow({
  name,
  pricePesewas,
  state,
  note,
  onAction,
}: {
  name: string;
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
      className={`flex min-h-[75px] items-center gap-2.5 rounded-card border-[1.5px] border-line p-2.5 ${soldOut ? "bg-disabled" : "bg-surface"}`}
    >
      <div className="h-[54px] w-11 shrink-0 rounded-[10px] bg-plate" aria-hidden />
      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-body font-semibold ${removed ? "text-muted line-through" : ""}`}
        >
          {name}
        </p>
        <p className="text-caption text-muted">{formatGhs(pricePesewas)}</p>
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

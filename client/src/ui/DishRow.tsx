// Matches the Figma "Dish row" component (S3 menu, S6 edit order).
// 75px tall, padding 10px, gap 10px, radius 14px, white with 1.5px border; sold-out rows use bg-disabled.
// Thumbnail: 44 x 54 plate-coloured tile. Name: Body/Strong 15px. Price: Caption 13px muted.
import { Button } from "./Button";

type State = "add" | "added" | "remove" | "soldout" | "unaffordable";

export function DishRow({
  name,
  price,
  state,
  onAction,
}: {
  name: string;
  price: number;
  state: State;
  onAction?: () => void;
}) {
  const soldOut = state === "soldout";
  return (
    <div
      className={`flex min-h-[75px] items-center gap-2.5 rounded-card border-[1.5px] border-line p-2.5 ${soldOut ? "bg-disabled" : "bg-surface"}`}
    >
      <div className="h-[54px] w-11 shrink-0 rounded-[10px] bg-plate" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-semibold">{name}</p>
        <p className="text-caption text-muted">GH₵ {price.toFixed(2)}</p>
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
      {soldOut && <span className="text-caption font-semibold text-warn">Sold out</span>}
    </div>
  );
}

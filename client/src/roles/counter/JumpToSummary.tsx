import { formatGhs } from "@hungerbytes/core";
import type { RefObject } from "react";
import { Button } from "../../ui";

/**
 * On a phone, the dishes (C2 · Edit order, C4) come before the order and its
 * Charge or Save button, which a long menu pushes out of sight. This bar stays
 * at the bottom with the total and goes straight to them. Wide screens show
 * both side by side and don't need it.
 */
export function JumpToSummary({
  portions,
  totalPesewas,
  label,
  target,
}: {
  portions: number;
  totalPesewas: number;
  label: string;
  target: RefObject<HTMLElement | null>;
}) {
  if (portions === 0) return null;
  return (
    <div className="sticky bottom-0 -mx-4 bg-gradient-to-t from-app from-60% to-transparent px-4 pt-6 pb-1 lg:hidden">
      <Button
        full
        onClick={() => {
          target.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          target.current?.focus({ preventScroll: true });
        }}
      >
        {portions} {portions === 1 ? "item" : "items"} · {formatGhs(totalPesewas)} · {label} ↓
      </Button>
    </div>
  );
}

// Matches the Figma "Chip" component: Tone = Good | Warn | Info.
// 26px tall pill, padding 5px 10px, radius 14px, Inter Semi Bold 13px.
// Used for: balance ("GH₵ 15.00 left"), Food held ✓, Counter busy, Found ✓, Paid ✓, Not on Meal Plan.
import type { ReactNode } from "react";

type Tone = "good" | "warn" | "info";
const tones: Record<Tone, string> = {
  good: "bg-good-tint text-good",
  warn: "bg-warn-tint text-warn",
  info: "bg-surface text-info",
};

export function Chip({ tone = "good", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-[26px] items-center whitespace-nowrap rounded-chip px-2.5 text-caption font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

// Matches the Figma "Button" component set: Primary, Secondary, Green, Danger, Tertiary.
// All variants: padding 12px 16px, radius 13px, Inter Bold 15px, content centred.
// Height is 44px (46px for outlined variants because of the 1.5px border).
import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "green" | "danger" | "tertiary";

const styles: Record<Variant, string> = {
  primary:   "bg-ink text-on-dark",                                  // dark main action, e.g. Confirm order
  secondary: "bg-surface text-ink border-[1.5px] border-line-strong", // e.g. Edit order, Back (Esc)
  green:     "bg-good text-on-dark",                                 // positive state, e.g. Added ✓, +20
  danger:    "bg-surface text-warn border-[1.5px] border-warn",      // destructive, e.g. Remove, Yes, cancel order
  tertiary:  "bg-transparent text-warn",                             // text-only, e.g. Cancel order link
};

export function Button({ variant = "primary", full = false, className = "", ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; full?: boolean }) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-button px-4 py-3 text-body font-bold
        transition-opacity disabled:opacity-40 disabled:cursor-not-allowed
        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info
        ${full ? "w-full" : ""} ${styles[variant]} ${className}`}
    />
  );
}

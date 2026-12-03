import type { ButtonHTMLAttributes } from "react";

/**
 * × : close a screen, a sheet or a message. 44 × 44 px to tap, with a name
 * that says what closing does ("Close, back to home"), since an icon alone
 * doesn't. `onDark` for the green come-now alert.
 */
export function CloseButton({
  label = "Close",
  onDark = false,
  className = "",
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & {
  label?: string;
  onDark?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`grid size-11 shrink-0 place-items-center rounded-button focus-visible:outline-2 focus-visible:outline-offset-2 ${
        onDark
          ? "text-white hover:bg-white/15 focus-visible:outline-white"
          : "text-ink hover:bg-ink/5 focus-visible:outline-info"
      } ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        aria-hidden
      >
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </button>
  );
}

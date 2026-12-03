import { formatPin } from "@hungerbytes/core";
import { useEffect, useRef } from "react";
import { clock, minutesUntil } from "../../lib/time";
import { Button, CloseButton } from "../../ui";

/**
 * The full-screen "come now" alert in the open app (F10 fallback, and for
 * anyone without push). Sound and vibration play when it appears. Same words
 * as the push notification (fix 3).
 */
export function ComeNowBanner({
  pin,
  deadline,
  onShowPin,
  onClose,
}: {
  pin: string;
  deadline: string;
  onShowPin(): void;
  onClose(): void;
}) {
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    main.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="come-now-title"
      aria-describedby="come-now-body"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-good px-6 text-center text-on-dark"
    >
      <CloseButton onDark onClick={onClose} className="absolute top-3 right-3" />
      <span
        className="grid size-20 place-items-center rounded-full bg-white/15 motion-safe:animate-pulse"
        aria-hidden
      >
        <svg
          viewBox="0 0 24 24"
          className="size-10"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z" />
          <path d="M10 20.5a2 2 0 0 0 4 0" />
        </svg>
      </span>
      <div className="flex flex-col gap-2">
        <h2 id="come-now-title" className="font-display text-[40px] leading-tight font-bold">
          It's your turn
        </h2>
        <p id="come-now-body" className="text-[18px] leading-snug text-white/90">
          Come to the counter now. Come within {minutesUntil(deadline)} min: food held until{" "}
          {clock(deadline)}.
        </p>
      </div>
      <div className="rounded-card bg-white px-8 py-4 text-ink">
        <p className="text-caption text-muted">Your PIN</p>
        <p className="font-display text-pin leading-none font-bold">{formatPin(pin)}</p>
      </div>
      <div className="flex w-full max-w-[350px] flex-col gap-3">
        <button
          ref={main}
          onClick={onShowPin}
          className="min-h-12 rounded-button bg-white font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Show my order
        </button>
        <Button variant="tertiary" className="text-white" onClick={onClose}>
          OK, I'm on my way
        </Button>
      </div>
    </div>
  );
}

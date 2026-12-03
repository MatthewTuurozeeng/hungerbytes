import { formatPin } from "@hungerbytes/core";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { Button, CloseButton } from "../../ui";

/**
 * S5b · Cancel confirmation, a bottom sheet over S5. "Keep my order" is the
 * main (and focused) button, so a stray tap does not cancel. ×, Esc and a tap
 * outside the sheet also keep the order.
 */
export function S5bCancelSheet({
  pin,
  onKeep,
  onCancelled,
}: {
  pin: string;
  onKeep(): void;
  onCancelled(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onKeep();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onKeep]);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await api("/orders/current", { method: "DELETE" });
      onCancelled();
    } catch {
      setBusy(false);
      setError("That didn't go through. Your order is still on. Try again.");
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/50" onClick={onKeep}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-title"
        aria-describedby="cancel-body"
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-[430px] flex-col gap-3 rounded-t-[20px] bg-surface p-5 pb-8 motion-safe:animate-[sheet-up_200ms_ease-out]"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="cancel-title" className="font-display text-screen font-bold">
            Cancel this order?
          </h2>
          <CloseButton
            label="Close, keep my order"
            onClick={onKeep}
            disabled={busy}
            className="-mt-2 -mr-2"
          />
        </div>
        <p id="cancel-body" className="text-body text-muted">
          Your food will be released and PIN {formatPin(pin)} will stop working. Nothing has been
          charged.
        </p>
        {error && (
          <p role="alert" className="text-body font-semibold text-warn">
            {error}
          </p>
        )}
        <Button full autoFocus onClick={onKeep} disabled={busy}>
          Keep my order
        </Button>
        <Button full variant="danger" onClick={cancel} disabled={busy} aria-busy={busy}>
          {busy ? "Cancelling…" : "Yes, cancel order"}
        </Button>
      </div>
    </div>
  );
}

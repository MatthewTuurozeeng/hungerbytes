import type { ReactNode } from "react";
import { CloseButton } from "./CloseButton";

/**
 * A message that stays until it is dismissed or replaced: "Saved", "Order
 * refunded", what just happened to an order. × closes it. A status, read out
 * when the screen reader is free; `alert` for a problem that needs reading now.
 */
export function Notice({
  tone = "good",
  alert = false,
  onClose,
  closeLabel = "Dismiss message",
  className = "",
  children,
}: {
  tone?: "good" | "warn";
  alert?: boolean;
  onClose?: () => void;
  closeLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={alert ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-card p-3 text-body ${
        tone === "warn"
          ? "border-[1.5px] border-warn bg-warn-tint text-warn"
          : "bg-good-tint text-good"
      } ${className}`}
    >
      <div className="min-w-0 flex-1 self-center font-semibold">{children}</div>
      {onClose && <CloseButton label={closeLabel} onClick={onClose} className="-my-2 -mr-2" />}
    </div>
  );
}

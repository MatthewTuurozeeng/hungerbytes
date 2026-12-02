import type { ChargeReceipt, CounterOrder } from "@hungerbytes/core";
import { useState } from "react";
import { useMenuToday } from "../../lib/menu";
import { useSession } from "../../lib/session";
import { C1Find, type FindError } from "./C1Find";
import { C2Check } from "./C2Check";
import { C2Edit } from "./C2Edit";
import { C3Paid } from "./C3Paid";
import { C4Walkup } from "./C4Walkup";
import { C6History } from "./C6History";

type Screen =
  | { at: "find"; error?: FindError; key: number }
  | { at: "check"; order: CounterOrder; key?: number }
  | { at: "edit"; order: CounterOrder }
  | { at: "walkup" }
  | { at: "history" }
  | { at: "paid"; receipt: ChargeReceipt };

/**
 * Counter desktop (C1–C5), keyboard only: PIN → Enter → Enter prints the coupon
 * → Enter for the next order. F4 on C2 edits the order first; F2 on C1 takes a
 * walk-up order (C4), which ends on the same C3; F6 shows the day's paid orders (C6). One flow, so the screens are states, not routes.
 */
export default function Counter() {
  const { user } = useSession();
  const [screen, setScreen] = useState<Screen>({ at: "find", key: 0 });
  // Today's menu with live stock, kept here so the walk-up screen (C4) opens ready.
  const today = useMenuToday();
  // A new key gives C1 a fresh, empty, focused PIN field.
  const fresh = (error?: FindError): Screen => ({ at: "find", error, key: Date.now() });

  switch (screen.at) {
    case "find":
      return (
        <C1Find
          key={screen.key}
          error={screen.error}
          onFound={(order) => setScreen({ at: "check", order })}
          onWalkup={() => setScreen({ at: "walkup" })}
          onHistory={() => setScreen({ at: "history" })}
        />
      );
    case "history":
      return <C6History onBack={() => setScreen(fresh())} />;
    case "walkup":
      return (
        <C4Walkup
          today={today}
          onBack={() => setScreen(fresh())}
          onPaid={(receipt) => setScreen({ at: "paid", receipt })}
        />
      );
    case "check":
      return (
        <C2Check
          key={screen.key}
          order={screen.order}
          onBack={() => setScreen(fresh())}
          onEdit={() => setScreen({ at: "edit", order: screen.order })}
          onGone={(error) => setScreen(fresh(error))}
          onCancelled={(notice) => setScreen(fresh(notice))}
          onPaid={(receipt) => setScreen({ at: "paid", receipt })}
        />
      );
    case "edit":
      return (
        <C2Edit
          order={screen.order}
          today={today}
          onCancel={() => setScreen({ at: "check", order: screen.order, key: Date.now() })}
          // A new C2 with the new items and the balance read again.
          onSaved={(order) => setScreen({ at: "check", order, key: Date.now() })}
          onGone={(error) => setScreen(fresh(error))}
        />
      );
    case "paid":
      return (
        <C3Paid
          receipt={screen.receipt}
          counter={`Counter · ${user?.displayName ?? ""}`}
          onNext={() => setScreen(fresh())}
        />
      );
  }
}

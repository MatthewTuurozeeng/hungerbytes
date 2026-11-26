import type { ChargeReceipt, CounterOrder } from "@hungerbytes/core";
import { useState } from "react";
import { useSession } from "../../lib/session";
import { C1Find, type FindError } from "./C1Find";
import { C2Check } from "./C2Check";
import { C3Paid } from "./C3Paid";

type Screen =
  | { at: "find"; error?: FindError; key: number }
  | { at: "check"; order: CounterOrder }
  | { at: "paid"; receipt: ChargeReceipt };

/**
 * Counter desktop (C1–C5), keyboard only: PIN → Enter → Enter prints the coupon
 * → Enter for the next order. One flow, so the screens are states, not routes.
 */
export default function Counter() {
  const { user } = useSession();
  const [screen, setScreen] = useState<Screen>({ at: "find", key: 0 });
  // A new key gives C1 a fresh, empty, focused PIN field.
  const fresh = (error?: FindError): Screen => ({ at: "find", error, key: Date.now() });

  switch (screen.at) {
    case "find":
      return (
        <C1Find
          key={screen.key}
          error={screen.error}
          onFound={(order) => setScreen({ at: "check", order })}
        />
      );
    case "check":
      return (
        <C2Check
          order={screen.order}
          onBack={() => setScreen(fresh())}
          onGone={(error) => setScreen(fresh(error))}
          onPaid={(receipt) => setScreen({ at: "paid", receipt })}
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

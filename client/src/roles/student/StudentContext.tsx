import { isOpen, type CurrentOrder } from "@hungerbytes/core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import { playComeNow, primeAlertSound } from "../../lib/alertSound";
import { ApiError, api } from "../../lib/api";
import { clock } from "../../lib/time";
import { useLive } from "../../lib/live";
import { useSession } from "../../lib/session";
import { ComeNowBanner } from "./ComeNowBanner";

interface Student {
  /** Item IDs in the cart, in the order they were added. One portion each. */
  cart: string[];
  toggle(itemId: string): void;
  remove(itemId: string): void;
  clearCart(): void;
  /** Meal Plan balance in pesewas; null while loading. */
  balance: number | null;
  /** undefined while loading; null when there is no open order today. */
  order: CurrentOrder | null | undefined;
  setOrder(order: CurrentOrder | null): void;
  /** What just happened to the order, shown on S2: "Order cancelled. Nothing was charged." */
  notice: Notice | null;
  /** The order was cancelled (here or in another tab): no open order, and say so. */
  orderCancelled(): void;
}

export const CANCELLED_NOTICE = "Order cancelled. Nothing was charged.";
export const PAID_NOTICE = "Paid ✓ Collect your food with your coupon.";
/** F11: the hold ran out before the student reached the counter. */
export const expiredNotice = (at: string) =>
  `Your order expired at ${clock(at)}. Nothing was charged. The food went back on the menu.`;

/** A line on S2 about the last order; `warn` when it didn't go the student's way. */
export interface Notice {
  text: string;
  tone: "good" | "warn";
}

const Ctx = createContext<Student | null>(null);

const cartKey = (userId: string) => `hb_cart:${userId}`;

function readCart(userId: string): string[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(cartKey(userId)) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The student's cart, balance and open order, shared by S2–S5. The cart is
 * kept in sessionStorage, so Back and a reload keep it (fix 1).
 */
export function StudentProvider({ children }: { children: ReactNode }) {
  const userId = useSession().user!.id;
  const [cart, setCart] = useState<string[]>(() => readCart(userId));
  const [balance, setBalance] = useState<number | null>(null);
  const [order, setOrderState] = useState<CurrentOrder | null | undefined>(undefined);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The "come now" alert in the open app, until the student closes it. */
  const [comeNow, setComeNow] = useState<{ pin: string; deadline: string } | null>(null);
  const navigate = useNavigate();

  // Sound needs one tap on the page first (browser rule); set it up on the first tap.
  useEffect(() => {
    window.addEventListener("pointerdown", primeAlertSound, { once: true });
    return () => window.removeEventListener("pointerdown", primeAlertSound);
  }, []);

  // A new order replaces any old notice.
  const setOrder = useCallback((o: CurrentOrder | null) => {
    if (o) setNotice(null);
    setOrderState(o);
  }, []);
  const orderCancelled = useCallback(() => {
    setNotice({ text: CANCELLED_NOTICE, tone: "good" });
    setOrderState(null);
  }, []);

  useEffect(() => {
    sessionStorage.setItem(cartKey(userId), JSON.stringify(cart));
  }, [userId, cart]);

  useEffect(() => {
    api<{ balancePesewas: number }>("/me/balance")
      .then((r) => setBalance(r.balancePesewas))
      .catch(() => setBalance(null));
    api<{ order: CurrentOrder }>("/orders/current")
      .then((r) => setOrderState(r.order))
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 404)) return;
        const { expiredAt } = (e.body ?? {}) as { expiredAt?: string | null };
        if (expiredAt) setNotice({ text: expiredNotice(expiredAt), tone: "warn" });
        setOrderState(null);
      });
  }, []);

  // Live position and status of the student's own order.
  useLive((m) => {
    if (m.t === "called") {
      setComeNow({ pin: m.pin, deadline: m.deadline });
      playComeNow();
      return;
    }
    if (m.t !== "order") return;
    // Cancelled (here or in another tab), expired or paid: no open order any more.
    // The cancel reply and this message can come in either order; both say the same.
    if (m.status === "CANCELLED") return orderCancelled();
    if (m.status === "PAID") setNotice({ text: PAID_NOTICE, tone: "good" });
    if (m.status === "EXPIRED") setNotice({ text: expiredNotice(m.deadline), tone: "warn" });
    if (!isOpen(m.status)) {
      setOrderState(null);
      return;
    }
    setOrderState((o) =>
      o ? { ...o, status: m.status, ahead: m.ahead, waitSec: m.waitSec, deadline: m.deadline } : o,
    );
  });

  const toggle = useCallback(
    (id: string) => setCart((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])),
    [],
  );
  const remove = useCallback((id: string) => setCart((c) => c.filter((x) => x !== id)), []);
  const clearCart = useCallback(() => setCart([]), []);

  const value = useMemo(
    () => ({ cart, toggle, remove, clearCart, balance, order, setOrder, notice, orderCancelled }),
    [cart, toggle, remove, clearCart, balance, order, setOrder, notice, orderCancelled],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      {comeNow && order && (
        <ComeNowBanner
          pin={comeNow.pin}
          deadline={comeNow.deadline}
          onShowPin={() => {
            setComeNow(null);
            navigate("/order");
          }}
          onClose={() => setComeNow(null)}
        />
      )}
    </Ctx.Provider>
  );
}

export function useStudent(): Student {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStudent must be used inside <StudentProvider>");
  return s;
}

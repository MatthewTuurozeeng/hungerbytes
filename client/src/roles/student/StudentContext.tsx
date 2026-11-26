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
import { ApiError, api } from "../../lib/api";
import { useLive } from "../../lib/live";
import { useSession } from "../../lib/session";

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
  const [order, setOrder] = useState<CurrentOrder | null | undefined>(undefined);

  useEffect(() => {
    sessionStorage.setItem(cartKey(userId), JSON.stringify(cart));
  }, [userId, cart]);

  useEffect(() => {
    api<{ balancePesewas: number }>("/me/balance")
      .then((r) => setBalance(r.balancePesewas))
      .catch(() => setBalance(null));
    api<{ order: CurrentOrder }>("/orders/current")
      .then((r) => setOrder(r.order))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) setOrder(null);
      });
  }, []);

  // Live position and status of the student's own order.
  useLive((m) => {
    if (m.t !== "order") return;
    // Cancelled (e.g. in another tab), expired or paid: no open order any more.
    if (!isOpen(m.status)) {
      setOrder(null);
      return;
    }
    setOrder((o) =>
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
    () => ({ cart, toggle, remove, clearCart, balance, order, setOrder }),
    [cart, toggle, remove, clearCart, balance, order],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStudent(): Student {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStudent must be used inside <StudentProvider>");
  return s;
}

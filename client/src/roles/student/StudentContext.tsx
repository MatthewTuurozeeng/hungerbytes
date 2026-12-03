import {
  MAX_PER_ITEM,
  isOpen,
  type CurrentOrder,
  type Favourite,
  type OrderLine,
} from "@hungerbytes/core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  /** The cart, in the order dishes were added, each with how many portions. */
  cart: OrderLine[];
  /** Portions of this dish in the cart; 0 if it isn't there. */
  qtyOf(itemId: string): number;
  /** Set a dish's portions (1 to MAX_PER_ITEM); 0 takes it out. */
  setQty(itemId: string, qty: number): void;
  /** In with one portion, or out (the takeout buttons on S4). */
  toggle(itemId: string): void;
  remove(itemId: string): void;
  clearCart(): void;
  /** Meal Plan balance in pesewas; null while loading (or if it couldn't load). */
  balance: number | null;
  /** The balance couldn't be loaded (no connection or a server problem). */
  balanceFailed: boolean;
  /** undefined while loading; null when there is no open order today. */
  order: CurrentOrder | null | undefined;
  setOrder(order: CurrentOrder | null): void;
  /** What just happened to the order, shown on S2: "Order cancelled. Nothing was charged." */
  notice: Notice | null;
  /** × on the notice. */
  dismissNotice(): void;
  /** The order was cancelled (here or in another tab): no open order, and say so. */
  orderCancelled(): void;
  /**
   * The server couldn't be reached and `order` is the copy kept on this phone
   * (F14), so S5 still shows the PIN. Its place in the queue may be out of date.
   */
  offline: boolean;
  /** Favourite dishes, oldest first, on today's menu or not; null while loading. */
  favourites: Favourite[] | null;
  isFavourite(itemId: string): boolean;
  /** Star or unstar a dish. Shown at once; put back if the server refuses. */
  toggleFavourite(itemId: string, name: string): void;
  /** Why the last star or unstar didn't save, if it didn't. */
  favouriteError: string | null;
  dismissFavouriteError(): void;
}

const CANCELLED_NOTICE = "Order cancelled. Nothing was charged.";
const PAID_NOTICE = "Paid ✓ Collect your food with your coupon.";
const REFUNDED_NOTICE =
  "Your order was cancelled at the counter and refunded. The Meal Plan part is back on your balance.";
/** F11: the hold ran out before the student reached the counter. */
const expiredNotice = (at: string) =>
  `Your order expired at ${clock(at)}. Nothing was charged. The food went back on the menu.`;

/** A line on S2 about the last order; `warn` when it didn't go the student's way. */
export interface Notice {
  text: string;
  tone: "good" | "warn";
}

const Ctx = createContext<Student | null>(null);

const cartKey = (userId: string) => `hb_cart:${userId}`;
/** The open order, kept on the phone for when there's no connection (F14). */
const orderKey = (userId: string) => `hb_order:${userId}`;

function savedOrder(userId: string): CurrentOrder | null {
  try {
    const o = JSON.parse(localStorage.getItem(orderKey(userId)) ?? "null") as CurrentOrder | null;
    // Only today's, and only while the food is still held.
    return o && Date.parse(o.deadline) > Date.now() ? o : null;
  } catch {
    return null;
  }
}

function readCart(userId: string): OrderLine[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(cartKey(userId)) ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.flatMap((x: unknown): OrderLine[] => {
      // A cart saved before quantities is a list of item IDs, one portion each.
      if (typeof x === "string") return [{ itemId: x, qty: 1 }];
      const l = x as Partial<OrderLine> | null;
      return typeof l?.itemId === "string" && Number.isInteger(l.qty) && l.qty! >= 1
        ? [{ itemId: l.itemId, qty: Math.min(l.qty!, MAX_PER_ITEM) }]
        : [];
    });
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
  const [cart, setCart] = useState<OrderLine[]>(() => readCart(userId));
  const [balance, setBalance] = useState<number | null>(null);
  const [order, setOrderState] = useState<CurrentOrder | null | undefined>(undefined);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [offline, setOffline] = useState(false);
  const [balanceFailed, setBalanceFailed] = useState(false);
  /** The "come now" alert in the open app, until the student closes it. */
  const [comeNow, setComeNow] = useState<{ pin: string; deadline: string } | null>(null);
  const navigate = useNavigate();
  const [favourites, setFavourites] = useState<Favourite[] | null>(null);
  const [favouriteError, setFavouriteError] = useState<string | null>(null);
  /** Only the answer to the latest star or unstar counts: taps can overtake each other. */
  const favouriteSeq = useRef(0);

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

  // Keep the open order on the phone; forget it once it's paid, cancelled or expired.
  useEffect(() => {
    if (order) localStorage.setItem(orderKey(userId), JSON.stringify(order));
    else if (order === null) localStorage.removeItem(orderKey(userId));
  }, [userId, order]);

  const loadBalance = useCallback(
    () =>
      api<{ balancePesewas: number }>("/me/balance").then((r) => {
        setBalance(r.balancePesewas);
        setBalanceFailed(false);
      }),
    [],
  );
  // The phone was put away: a new day (the full amount again) or a top-up meanwhile.
  // If it can't load, the last balance stays.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") loadBalance().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [loadBalance]);

  useEffect(() => {
    loadBalance().catch(() => {
      setBalance(null);
      setBalanceFailed(true);
    });
    api<{ order: CurrentOrder }>("/orders/current")
      .then((r) => setOrderState(r.order))
      .catch((e: unknown) => {
        if (!(e instanceof ApiError) || e.status >= 500) {
          // No connection or a server problem: show the order kept on this phone, if any.
          setOffline(true);
          setOrderState(savedOrder(userId));
          return;
        }
        if (e.status !== 404) return setOrderState(null);
        const { expiredAt } = (e.body ?? {}) as { expiredAt?: string | null };
        if (expiredAt) setNotice({ text: expiredNotice(expiredAt), tone: "warn" });
        setOrderState(null);
      });
  }, [userId, loadBalance]);

  const loadFavourites = useCallback(
    () =>
      api<{ favourites: Favourite[] }>("/me/favourites")
        .then((r) => setFavourites(r.favourites))
        .catch(() => setFavourites((f) => f ?? [])),
    [],
  );
  useEffect(() => {
    void loadFavourites();
  }, [loadFavourites]);

  const toggleFavourite = useCallback(
    (itemId: string, name: string) => {
      const starring = !favourites?.some((f) => f.id === itemId);
      const seq = ++favouriteSeq.current;
      setFavouriteError(null);
      setFavourites((f) =>
        starring ? [...(f ?? []), { id: itemId, name }] : (f ?? []).filter((x) => x.id !== itemId),
      );
      api<{ favourites: Favourite[] }>(`/me/favourites/${encodeURIComponent(itemId)}`, {
        method: starring ? "PUT" : "DELETE",
      })
        .then((r) => {
          if (seq === favouriteSeq.current) setFavourites(r.favourites);
        })
        .catch((e: unknown) => {
          setFavouriteError(
            e instanceof ApiError && e.code === "too_many_favourites"
              ? `You can keep up to ${String(e.body.max)} favourites. Unstar one first.`
              : `Couldn't ${starring ? "save" : "remove"} ${name} ${starring ? "as a favourite" : "from your favourites"}. Try again.`,
          );
          void loadFavourites(); // back to what is saved
        });
    },
    [favourites, loadFavourites],
  );
  const dismissNotice = useCallback(() => setNotice(null), []);
  const dismissFavouriteError = useCallback(() => setFavouriteError(null), []);
  const isFavourite = useCallback(
    (itemId: string) => !!favourites?.some((f) => f.id === itemId),
    [favourites],
  );

  // Live position and status of the student's own order.
  useLive((m) => {
    if (m.t === "called") {
      setComeNow({ pin: m.pin, deadline: m.deadline });
      playComeNow();
      return;
    }
    if (m.t !== "order") return;
    setOffline(false);
    // Cancelled (here or in another tab), expired or paid: no open order any more.
    // The cancel reply and this message can come in either order; both say the same.
    if (m.status === "CANCELLED") return orderCancelled();
    if (m.status === "PAID") {
      setNotice({ text: PAID_NOTICE, tone: "good" });
      loadBalance().catch(() => undefined); // less what was just spent
    }
    if (m.status === "REFUNDED") {
      setNotice({ text: REFUNDED_NOTICE, tone: "good" });
      loadBalance().catch(() => undefined); // with the refund back on it
    }
    if (m.status === "EXPIRED") setNotice({ text: expiredNotice(m.deadline), tone: "warn" });
    if (!isOpen(m.status)) {
      setOrderState(null);
      return;
    }
    setOrderState((o) =>
      o
        ? {
            ...o,
            status: m.status,
            ahead: m.ahead,
            waitSec: m.waitSec,
            deadline: m.deadline,
            // The counter may have added or changed items (C2 · Edit order).
            ...(m.items && m.totalPesewas !== undefined
              ? { items: m.items, totalPesewas: m.totalPesewas }
              : {}),
          }
        : o,
    );
  });

  const qtyOf = useCallback((id: string) => cart.find((l) => l.itemId === id)?.qty ?? 0, [cart]);
  const setQty = useCallback((id: string, qty: number) => {
    const n = Math.max(0, Math.min(MAX_PER_ITEM, Math.floor(qty)));
    setCart((c) => {
      if (n === 0) return c.filter((l) => l.itemId !== id);
      return c.some((l) => l.itemId === id)
        ? c.map((l) => (l.itemId === id ? { ...l, qty: n } : l))
        : [...c, { itemId: id, qty: n }];
    });
  }, []);
  const toggle = useCallback(
    (id: string) =>
      setCart((c) =>
        c.some((l) => l.itemId === id)
          ? c.filter((l) => l.itemId !== id)
          : [...c, { itemId: id, qty: 1 }],
      ),
    [],
  );
  const remove = useCallback((id: string) => setCart((c) => c.filter((l) => l.itemId !== id)), []);
  const clearCart = useCallback(() => setCart([]), []);

  const value = useMemo(
    () => ({
      cart,
      qtyOf,
      setQty,
      toggle,
      remove,
      clearCart,
      balance,
      balanceFailed,
      order,
      setOrder,
      notice,
      dismissNotice,
      orderCancelled,
      offline,
      favourites,
      isFavourite,
      toggleFavourite,
      favouriteError,
      dismissFavouriteError,
    }),
    [
      cart,
      qtyOf,
      setQty,
      toggle,
      remove,
      clearCart,
      balance,
      balanceFailed,
      order,
      setOrder,
      notice,
      dismissNotice,
      orderCancelled,
      offline,
      favourites,
      isFavourite,
      toggleFavourite,
      favouriteError,
      dismissFavouriteError,
    ],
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

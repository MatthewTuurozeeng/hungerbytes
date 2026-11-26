import type { Live, MenuToday, MenuTodayItem } from "@hungerbytes/core";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useLive } from "./live";

type StockItem = Extract<Live, { t: "stock" }>["items"][number];

/**
 * Today's menu (S2, S3): fetched once, then kept current by the live `stock`
 * messages, so a dish the kitchen marks sold out changes without a refresh.
 * S2 and S3 both read this, so the two lists always agree (fix 8).
 */
export function useMenuToday(): {
  menu: MenuToday | null;
  error: boolean;
  reload(): void;
} {
  const [menu, setMenu] = useState<MenuToday | null>(null);
  const [live, setLive] = useState<Record<string, StockItem>>({});
  const [error, setError] = useState(false);

  const reload = useCallback(() => {
    api<MenuToday>("/menu/today")
      .then((m) => {
        setMenu(m);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);
  useEffect(reload, [reload]);

  useLive((m) => {
    if (m.t === "stock") setLive(Object.fromEntries(m.items.map((i) => [i.id, i])));
  });

  const merged: MenuToday | null = menu && {
    ...menu,
    items: menu.items.map((i): MenuTodayItem => {
      const s = live[i.id];
      return s ? { ...i, left: s.left, soldOut: s.soldOut } : i;
    }),
  };
  return { menu: merged, error, reload };
}

/** The signed-in student's Meal Plan balance in pesewas. */
export function useBalance(): number | null {
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    api<{ balancePesewas: number }>("/me/balance")
      .then((r) => setBalance(r.balancePesewas))
      .catch(() => setBalance(null));
  }, []);
  return balance;
}

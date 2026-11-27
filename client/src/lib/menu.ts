import type { Live, MenuToday, MenuTodayItem } from "@hungerbytes/core";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useLive } from "./live";

type StockItem = Extract<Live, { t: "stock" }>["items"][number];

/**
 * Today's menu (S2, S3): fetched once, then kept current by the live `stock`
 * messages, so a dish the kitchen marks sold out changes without a refresh.
 * The counter wait (S2) follows the live `queue` messages the same way, and a
 * `menu` message (the kitchen added a dish or a photo) loads it again.
 * S2 and S3 both read this, so the two lists always agree (fix 8).
 */
export function useMenuToday(): {
  menu: MenuToday | null;
  error: boolean;
  reload(): void;
} {
  const [menu, setMenu] = useState<MenuToday | null>(null);
  const [live, setLive] = useState<Record<string, StockItem>>({});
  const [queue, setQueue] = useState<{ ahead: number; waitSec: number; open: boolean } | null>(
    null,
  );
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
    // A new dish or a new photo: load the menu again.
    if (m.t === "menu") reload();
    if (m.t === "stock") {
      setLive(Object.fromEntries(m.items.map((i) => [i.id, i])));
      if (menu && m.items.some((i) => !menu.items.some((x) => x.id === i.id))) reload();
    }
    if (m.t === "queue") setQueue({ ahead: m.ahead, waitSec: m.waitSec, open: m.open });
  });

  const merged: MenuToday | null = menu && {
    ...menu,
    counter: queue ? { ...menu.counter, ...queue } : menu.counter,
    items: menu.items.map((i): MenuTodayItem => {
      const s = live[i.id];
      return s ? { ...i, left: s.left, soldOut: s.soldOut } : i;
    }),
  };
  return { menu: merged, error, reload };
}

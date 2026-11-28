import type { MenuItem, Order } from "../src";

/** The seed menu (README section 9). */
export const menu = {
  jollof: { id: "jollof", name: "Jollof rice", pricePesewas: 1500 },
  chicken: { id: "chicken", name: "Fried chicken", pricePesewas: 1500 },
  fish: { id: "fish", name: "Fried fish", pricePesewas: 2000 },
  egg: { id: "egg", name: "Boiled egg", pricePesewas: 500 },
  waakye: { id: "waakye", name: "Waakye", pricePesewas: 1800 },
  banku: { id: "banku", name: "Banku", pricePesewas: 5000 },
} satisfies Record<string, MenuItem>;

export const line = (m: MenuItem, qty = 1) => ({ itemId: m.id, pricePesewas: m.pricePesewas, qty });

export const at = (hhmm: string) => `2026-11-26T${hhmm}:00.000Z`;

export function order(over: Partial<Order> = {}): Order {
  return {
    id: "o1",
    ticket: 27,
    pin: "48219",
    status: "WAITING",
    items: [line(menu.jollof), line(menu.chicken)],
    confirmedAt: at("12:00"),
    calledAt: null,
    ...over,
  };
}

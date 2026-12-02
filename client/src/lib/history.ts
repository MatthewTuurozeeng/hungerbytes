import type { HistoryOrder, OrderStatus } from "@hungerbytes/core";

/** How an order ended, in a word, and its chip colour. S8, S9 and C6. */
export function statusLabel(status: OrderStatus): { text: string; tone: "good" | "warn" | "info" } {
  switch (status) {
    case "PAID":
    case "COLLECTED":
      return { text: "Paid", tone: "good" };
    case "CANCELLED":
      return { text: "Cancelled", tone: "warn" };
    case "EXPIRED":
      return { text: "Expired", tone: "warn" };
    case "REFUNDED":
      return { text: "Refunded", tone: "info" };
    default:
      return { text: "In progress", tone: "info" };
  }
}

/** The order is still open: it is on S5, not finished history. */
export const isOpen = (o: Pick<HistoryOrder, "status">) =>
  o.status === "WAITING" || o.status === "CALLED";

/** "Today", "Yesterday" or "Wed 26 Nov" (2025 added if not this year), for an Accra date. */
export function dayLabel(date: string, now = new Date()): string {
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  if (date === today) return "Today";
  if (date === yesterday) return "Yesterday";
  const d = new Date(`${date}T12:00:00Z`);
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
    timeZone: "Africa/Accra",
  });
}

/** "2 × Chicken thigh, Water 0.5 L": a line short enough for a list row. */
export function itemsSummary(items: HistoryOrder["items"]): string {
  return items.map((i) => (i.qty > 1 ? `${i.qty} × ${i.name}` : i.name)).join(", ");
}

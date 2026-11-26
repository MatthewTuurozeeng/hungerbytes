export const ROLES = ["student", "counter", "kitchen", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ORDER_STATUSES = [
  "WAITING",
  "CALLED",
  "PAID",
  "COLLECTED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Money is always whole pesewas. GH₵ 15.00 = 1500. */
export type Pesewas = number;

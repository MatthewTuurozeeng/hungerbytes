import type { CounterHistoryOrder, HistoryOrder } from "@hungerbytes/core";
import { and, asc, desc, eq, gte, inArray, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { schema, type Db } from "./db";

const staff = alias(schema.users, "staff");

/**
 * Orders with their items, how they were paid and who charged them, newest
 * first: the student's history (S8) and the counter's (C6). `where` filters
 * `orders`. Items and the cashier are read with the same filter joined, never
 * as a list of IDs, so a busy day stays under D1's 100 bound parameters.
 */
export async function historyOrders(
  db: Db,
  where: SQL,
  limit?: number,
): Promise<CounterHistoryOrder[]> {
  const o = schema.orders;
  const query = db
    .select({
      order: o,
      studentName: schema.users.displayName,
      studentId: schema.users.studentId,
    })
    .from(o)
    .leftJoin(schema.users, eq(schema.users.id, o.userId))
    .where(where)
    .orderBy(desc(o.confirmedAt), desc(o.ticket));
  const rows = limit === undefined ? await query : await query.limit(limit);
  if (rows.length === 0) return [];

  // Only as far back as the oldest order read (a page of a student's history).
  const span = and(where, gte(o.confirmedAt, rows.at(-1)!.order.confirmedAt))!;
  const [items, charged] = await Promise.all([
    db
      .select({
        orderId: schema.orderItems.orderId,
        itemId: schema.orderItems.itemId,
        qty: schema.orderItems.qty,
        pricePesewas: schema.orderItems.pricePesewas,
        name: schema.menuItems.name,
      })
      .from(schema.orderItems)
      .innerJoin(o, eq(o.id, schema.orderItems.orderId))
      .innerJoin(schema.menuItems, eq(schema.menuItems.id, schema.orderItems.itemId))
      .where(span)
      .orderBy(asc(schema.menuItems.sort)),
    db
      .select({
        orderId: schema.timingLog.orderId,
        event: schema.timingLog.event,
        name: staff.displayName,
      })
      .from(schema.timingLog)
      .innerJoin(o, eq(o.id, schema.timingLog.orderId))
      .innerJoin(staff, eq(staff.id, schema.timingLog.counterUserId))
      .where(and(span, inArray(schema.timingLog.event, ["charged", "refunded"]))),
  ]);

  const itemsOf = new Map<string, HistoryOrder["items"]>();
  for (const { orderId, ...item } of items) {
    itemsOf.set(orderId, [...(itemsOf.get(orderId) ?? []), item]);
  }
  const byEvent = (event: string) =>
    new Map(charged.filter((c) => c.event === event).map((c) => [c.orderId, c.name]));
  const servedBy = byEvent("charged");
  const refundedBy = byEvent("refunded");

  return rows.map(({ order, studentName, studentId }) => {
    // A student's order says meal_plan from the start; it is paid only once paid_at is set.
    const method = order.paidAt ? order.paymentMethod : null;
    return {
      id: order.id,
      date: order.date,
      ticket: order.ticket,
      status: order.status,
      items: itemsOf.get(order.id) ?? [],
      totalPesewas: order.totalPesewas,
      confirmedAt: order.confirmedAt,
      paidAt: order.paidAt,
      cancelledAt: order.cancelledAt,
      expiredAt: order.expiredAt,
      refundedAt: order.refundedAt,
      paymentMethod: method,
      mealPlanPesewas: method === "meal_plan" ? order.totalPesewas - order.differencePesewas : 0,
      differencePesewas: order.differencePesewas,
      differenceMethod: order.differenceMethod,
      student: order.userId ? { name: studentName ?? "Unknown", studentId } : null,
      servedBy: servedBy.get(order.id) ?? null,
      refundedBy: refundedBy.get(order.id) ?? null,
    };
  });
}

/** The student's own view: no student details or cashier. */
export function forStudent(order: CounterHistoryOrder): HistoryOrder {
  const own: Partial<CounterHistoryOrder> = { ...order };
  delete own.student;
  delete own.servedBy;
  delete own.refundedBy;
  return own as HistoryOrder;
}

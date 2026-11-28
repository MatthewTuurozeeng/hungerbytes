import { describe, expect, it } from "vitest";
import { historyTotals, paidWith, paymentLabel, type HistoryOrder } from "../src";

const order = (o: Partial<HistoryOrder>): HistoryOrder => ({
  id: "o",
  date: "2026-11-28",
  ticket: 1,
  status: "PAID",
  items: [],
  totalPesewas: 3000,
  confirmedAt: "2026-11-28T12:00:00.000Z",
  paidAt: "2026-11-28T12:10:00.000Z",
  cancelledAt: null,
  expiredAt: null,
  paymentMethod: "meal_plan",
  mealPlanPesewas: 3000,
  differencePesewas: 0,
  differenceMethod: null,
  ...o,
});

describe("paymentLabel", () => {
  it("names the method, and a difference paid at the counter", () => {
    expect(paymentLabel(order({}))).toBe("Meal Plan");
    expect(paymentLabel(order({ paymentMethod: "cash" }))).toBe("Cash");
    expect(paymentLabel(order({ paymentMethod: "momo" }))).toBe("MoMo");
    expect(
      paymentLabel(
        order({ mealPlanPesewas: 1500, differencePesewas: 1500, differenceMethod: "momo" }),
      ),
    ).toBe("Meal Plan + MoMo GH₵ 15.00");
    expect(paymentLabel(order({ status: "CANCELLED", paymentMethod: null }))).toBeNull();
  });
});

describe("historyTotals and paidWith", () => {
  const day = [
    order({}), // Meal Plan 30
    order({ mealPlanPesewas: 1000, differencePesewas: 2000, differenceMethod: "cash" }),
    order({ paymentMethod: "cash", mealPlanPesewas: 0, totalPesewas: 800 }),
    order({ paymentMethod: "momo", mealPlanPesewas: 0, totalPesewas: 1500 }),
    order({ status: "EXPIRED", paymentMethod: null, mealPlanPesewas: 0 }),
  ];

  it("adds up the day by method; unpaid orders don't count", () => {
    expect(historyTotals(day)).toEqual({
      orders: 4,
      totalPesewas: 3000 + 3000 + 800 + 1500,
      mealPlanPesewas: 3000 + 1000,
      cashPesewas: 2000 + 800,
      momoPesewas: 1500,
    });
  });

  it("a Meal Plan order with a cash difference shows under Cash too", () => {
    expect(day.filter((o) => paidWith(o, "cash")).length).toBe(2);
    expect(day.filter((o) => paidWith(o, "meal_plan")).length).toBe(2);
    expect(day.filter((o) => paidWith(o, "momo")).length).toBe(1);
  });
});

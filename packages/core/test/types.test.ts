import { describe, expect, it } from "vitest";
import { ORDER_STATUSES, ROLES } from "../src";

describe("core types", () => {
  it("has the four roles from the spec", () => {
    expect(ROLES).toEqual(["student", "counter", "kitchen", "admin"]);
  });
  it("has the six order statuses", () => {
    expect(ORDER_STATUSES).toEqual([
      "WAITING",
      "CALLED",
      "PAID",
      "CANCELLED",
      "EXPIRED",
      "REFUNDED",
    ]);
  });
});

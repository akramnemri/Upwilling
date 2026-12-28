import { describe, expect, it } from "vitest";

import { nextStatus, ORDER_STATUSES, type HandledEvent, type OrderStatus } from "./order-status";

const event = (name: string, paymentStatus = "unpaid") => ({
  type: `checkout.session.${name}` as HandledEvent,
  paymentStatus,
});

describe("nextStatus", () => {
  it.each<[OrderStatus, ReturnType<typeof event>, OrderStatus]>([
    ["awaiting_payment", event("completed", "paid"), "paid"],
    ["awaiting_payment", event("completed", "no_payment_required"), "paid"],
    ["awaiting_payment", event("completed"), "processing"],
    ["awaiting_payment", event("expired"), "cancelled"],
    ["processing", event("async_payment_succeeded"), "paid"],
    ["processing", event("async_payment_failed"), "payment_failed"],
    ["processing", event("expired"), "processing"],
    // Events arriving late or in the wrong order.
    ["awaiting_payment", event("async_payment_succeeded"), "paid"],
    ["payment_failed", event("completed"), "payment_failed"],
    ["cancelled", event("completed"), "cancelled"],
    ["cancelled", event("completed", "paid"), "paid"],
  ])("%s + %o gives %s", (current, received, expected) => {
    expect(nextStatus(current, received)).toBe(expected);
  });

  it("never leaves `paid`", () => {
    for (const name of [
      "completed",
      "async_payment_succeeded",
      "async_payment_failed",
      "expired",
    ]) {
      expect(nextStatus("paid", event(name))).toBe("paid");
    }
  });

  it("reaches the same end whatever the order of a delayed payment's two events", () => {
    for (const last of ["async_payment_succeeded", "async_payment_failed"]) {
      const inOrder = nextStatus(nextStatus("awaiting_payment", event("completed")), event(last));
      const reversed = nextStatus(nextStatus("awaiting_payment", event(last)), event("completed"));
      expect(reversed).toBe(inOrder);
      expect(ORDER_STATUSES.map(({ value }) => value)).toContain(inOrder);
    }
  });
});

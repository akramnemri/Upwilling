import { describe, expect, it } from "vitest";

import { nextStatus, type HandledEvent, type OrderStatus } from "./order-status";

const completedPaid = { type: "checkout.session.completed", paymentStatus: "paid" } as const;
const completedUnpaid = { type: "checkout.session.completed", paymentStatus: "unpaid" } as const;
const succeeded = {
  type: "checkout.session.async_payment_succeeded",
  paymentStatus: "paid",
} as const;
const failed = {
  type: "checkout.session.async_payment_failed",
  paymentStatus: "unpaid",
} as const;
const expired = { type: "checkout.session.expired", paymentStatus: "unpaid" } as const;

type Event = { type: HandledEvent; paymentStatus: string };
const apply = (events: Event[]): OrderStatus =>
  events.reduce<OrderStatus>((status, event) => nextStatus(status, event), "awaiting_payment");

describe("nextStatus", () => {
  it.each([
    ["card payment", [completedPaid], "paid"],
    ["delayed payment, waiting", [completedUnpaid], "processing"],
    ["delayed payment, received", [completedUnpaid, succeeded], "paid"],
    ["delayed payment, received, events reversed", [succeeded, completedUnpaid], "paid"],
    ["delayed payment, refused", [completedUnpaid, failed], "payment_failed"],
    ["delayed payment, refused, events reversed", [failed, completedUnpaid], "payment_failed"],
    ["abandoned page", [expired], "cancelled"],
    ["expired arriving after paid", [completedPaid, expired], "paid"],
    ["money received after expired", [expired, completedPaid], "paid"],
    ["failure arriving after paid", [completedPaid, failed], "paid"],
    ["same event twice", [completedPaid, completedPaid], "paid"],
  ] satisfies [string, Event[], OrderStatus][])("%s", (_name, events, expected) => {
    expect(apply(events)).toBe(expected);
  });
});

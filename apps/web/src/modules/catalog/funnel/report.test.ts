import { describe, expect, it } from "vitest";

import { funnelByTraining, ofTraining, toFunnel, type FunnelEvents } from "./report";

const event = (
  name: string,
  count: number,
  properties: Record<string, unknown> = {},
): FunnelEvents => ({
  name,
  count,
  properties: { training: 1, session: 1, seats: 2, ...properties },
});

const MONTH: readonly FunnelEvents[] = [
  event("order_form_opened", 20),
  event("order_placed", 6, { reduced: false }),
  event("order_placed", 4, { reduced: true }),
  event("order_payment_opened", 9, { reduced: false }),
  event("order_paid", 3, { reduction: "none" }),
  event("order_paid", 1, { reduction: "group", seats: 10 }),
  event("order_cancelled", 1, { reason: "given_up" }),
  event("order_cancelled", 2, { reason: "expired" }),
  event("order_to_refund", 1, { reason: "seats_lost" }),
  event("order_to_refund", 1, { reason: "session_cancelled" }),
];

describe("toFunnel", () => {
  it("counts the steps and what is lost between them", () => {
    expect(toFunnel(MONTH).steps).toEqual([
      { key: "formOpened", count: 20, lost: null, lostPercent: null },
      { key: "placed", count: 10, lost: 10, lostPercent: 50 },
      { key: "paymentOpened", count: 9, lost: 1, lostPercent: 10 },
      { key: "paid", count: 4, lost: 5, lostPercent: 56 },
    ]);
  });

  it("explains every order that was not paid, and the explanations add up", () => {
    const { unpaid } = toFunnel(MONTH);
    expect(unpaid).toEqual({
      total: 6,
      reasons: { given_up: 1, expired: 2, session_cancelled: 0, seats_lost: 1 },
      open: 2,
    });
    const explained = Object.values(unpaid.reasons).reduce((sum, count) => sum + count, 0);
    expect(explained + unpaid.open).toBe(unpaid.total);
  });

  it("does not count an order paid then refunded, or paid after its cancellation, as waiting", () => {
    const { unpaid, refunds } = toFunnel([
      event("order_placed", 2),
      event("order_paid", 1, { reduction: "none" }),
      event("order_to_refund", 1, { reason: "session_cancelled" }),
      event("order_cancelled", 1, { reason: "expired" }),
      event("order_to_refund", 1, { reason: "paid_after_cancellation" }),
    ]);
    expect(unpaid).toMatchObject({ total: 1, open: 0 });
    expect(refunds).toEqual({ seats_lost: 0, paid_after_cancellation: 1, session_cancelled: 1 });
  });

  it("adds up orders and seats by reduction", () => {
    expect(toFunnel(MONTH).paid).toEqual({
      none: { orders: 3, seats: 6 },
      code: { orders: 0, seats: 0 },
      member: { orders: 0, seats: 0 },
      group: { orders: 1, seats: 10 },
    });
  });

  it("never shows a negative loss when an earlier step was not counted", () => {
    const { steps, unpaid } = toFunnel([
      event("order_placed", 1),
      event("order_paid", 3, { reduction: "none" }),
    ]);
    expect(steps.map(({ lost, lostPercent }) => [lost, lostPercent])).toEqual([
      [null, null],
      [0, null],
      [1, 100],
      [0, null],
    ]);
    expect(unpaid).toMatchObject({ total: 0, open: 0 });
  });

  it("is all zeros without events", () => {
    const { steps, unpaid } = toFunnel([]);
    expect(steps.every(({ count }) => count === 0)).toBe(true);
    expect(unpaid).toMatchObject({ total: 0, open: 0 });
  });
});

describe("orders by transfer", () => {
  const transfer = { payment: "transfer" };
  const card = { payment: "card" };

  it("have no payment page to miss, and are not lost while they are awaited", () => {
    const { steps, transfers, unpaid } = toFunnel([
      event("order_placed", 4),
      event("order_placed", 6, card),
      event("order_placed", 5, transfer),
      event("order_payment_opened", 9, card),
      event("order_paid", 7, { ...card, reduction: "none" }),
      event("order_paid", 2, { ...transfer, reduction: "none" }),
      event("order_cancelled", 1, { ...transfer, reason: "expired" }),
    ]);
    expect(transfers).toBe(5);
    expect(steps.slice(1)).toEqual([
      { key: "placed", count: 15, lost: 0, lostPercent: null },
      // Ten by card, one of them without its page. An event without a means of payment is by card.
      { key: "paymentOpened", count: 9, lost: 1, lostPercent: 10 },
      // Two by card, one transfer that never came. The two still awaited are not lost.
      { key: "paid", count: 9, lost: 3, lostPercent: 21 },
    ]);
    expect(unpaid).toMatchObject({ total: 6, reasons: { expired: 1 }, open: 5 });
  });

  it("paid too late are lost, and a transfer counted only once paid makes no loss", () => {
    const late = toFunnel([
      event("order_placed", 1, transfer),
      event("order_to_refund", 1, { ...transfer, reason: "seats_lost" }),
    ]);
    expect(late.steps.at(-1)).toMatchObject({ count: 0, lost: 1, lostPercent: 100 });
    const uncounted = toFunnel([event("order_paid", 1, { ...transfer, reduction: "none" })]);
    expect(uncounted.steps.at(-1)).toMatchObject({ count: 1, lost: 0, lostPercent: null });
  });
});

describe("by training", () => {
  const events = [
    ...MONTH,
    event("order_placed", 12, { training: 2 }),
    event("order_form_opened", 1, { training: 3 }),
  ];

  it("gives one line each, most orders first", () => {
    expect(funnelByTraining(events)).toEqual([
      { trainingId: 2, formOpened: 0, placed: 12, paid: 0, unpaid: 12 },
      { trainingId: 1, formOpened: 20, placed: 10, paid: 4, unpaid: 6 },
      { trainingId: 3, formOpened: 1, placed: 0, paid: 0, unpaid: 0 },
    ]);
  });

  it("keeps one training's events only", () => {
    expect(toFunnel(ofTraining(events, 1))).toEqual(toFunnel(MONTH));
  });
});

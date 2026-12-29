/**
 * The purchase funnel of the academy, worked out from the counted events (Task 7.5; DA-02, ADR-040). Pure functions, free of
 * Payload and Next.js imports.
 */

/** Why an order ended without a payment. */
export const CANCEL_REASONS = ["given_up", "expired", "session_cancelled"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
/** Why the money of an order must be given back. */
export const REFUND_REASONS = [
  "seats_lost",
  "paid_after_cancellation",
  "session_cancelled",
] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];
export const PAID_REDUCTIONS = ["none", "code", "member", "group"] as const;
export type PaidReduction = (typeof PAID_REDUCTIONS)[number];

export const FUNNEL_EVENTS = [
  "order_form_opened",
  "order_placed",
  "order_payment_opened",
  "order_paid",
  "order_cancelled",
  "order_to_refund",
] as const;

/** Events with the same name and properties, as the database adds them up. */
export type FunnelEvents = {
  readonly name: string;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly count: number;
};

export type FunnelStep = {
  readonly key: "formOpened" | "placed" | "paymentOpened" | "paid";
  readonly count: number;
  /** Lost since the step before; null for the first step. */
  readonly lost: number | null;
  /** The same out of a hundred; null when there was nobody to lose. */
  readonly lostPercent: number | null;
};

export type Funnel = {
  /** `paymentOpened` is about the orders by card only: a transfer has no payment page (Task 7.3). */
  readonly steps: readonly FunnelStep[];
  /** Among the orders placed, those to be paid by transfer. */
  readonly transfers: number;
  /** What became of the orders placed and not paid. `seats_lost` was paid, but too late to have seats. */
  readonly unpaid: {
    readonly total: number;
    readonly reasons: Readonly<Record<CancelReason | "seats_lost", number>>;
    /** Neither paid nor ended: still waiting for the payment, or its end could not be counted. */
    readonly open: number;
  };
  readonly paid: Readonly<
    Record<PaidReduction, { readonly orders: number; readonly seats: number }>
  >;
  readonly refunds: Readonly<Record<RefundReason, number>>;
};

const sum = (events: readonly FunnelEvents[]): number =>
  events.reduce((total, { count }) => total + count, 0);

const isTransfer = ({ properties }: FunnelEvents): boolean => properties.payment === "transfer";

const byValue = <Value extends string>(
  events: readonly FunnelEvents[],
  property: string,
  values: readonly Value[],
): Record<Value, FunnelEvents[]> =>
  Object.fromEntries(
    values.map((value) => [
      value,
      events.filter(({ properties }) => properties[property] === value),
    ]),
  ) as Record<Value, FunnelEvents[]>;

/**
 * A step can only count more than the one before when something was not counted (switch turned on meanwhile, a failure): then
 * nothing is said to be lost.
 */
const lostSince = (before: number, count: number) => lostAmong(before, Math.max(0, before - count));
const lostAmong = (before: number, lost: number) => ({
  lost,
  lostPercent: before === 0 ? null : Math.round((lost / before) * 100),
});

export function toFunnel(events: readonly FunnelEvents[]): Funnel {
  const named = (wanted: (typeof FUNNEL_EVENTS)[number]) =>
    events.filter(({ name }) => name === wanted);
  const formOpened = sum(named("order_form_opened"));
  const placed = sum(named("order_placed"));
  const paymentOpened = sum(named("order_payment_opened"));
  const paid = sum(named("order_paid"));
  const cancelled = byValue(named("order_cancelled"), "reason", CANCEL_REASONS);
  const refunds = byValue(named("order_to_refund"), "reason", REFUND_REASONS);
  const reasons = {
    given_up: sum(cancelled.given_up),
    expired: sum(cancelled.expired),
    session_cancelled: sum(cancelled.session_cancelled),
    seats_lost: sum(refunds.seats_lost),
  };
  const ended = Object.values(reasons).reduce((total, count) => total + count, 0);
  const paidWith = byValue(named("order_paid"), "reduction", PAID_REDUCTIONS);
  const ordersAndSeats = (paidEvents: readonly FunnelEvents[]) => ({
    orders: sum(paidEvents),
    seats: paidEvents.reduce(
      (total, { properties, count }) => total + Number(properties.seats ?? 0) * count,
      0,
    ),
  });
  const unpaid = Math.max(0, placed - paid);
  const transfers = sum(named("order_placed").filter(isTransfer));
  const cardPaid = sum(named("order_paid").filter((event) => !isTransfer(event)));
  // A transfer may be awaited for weeks: it is lost only once its order has ended without it.
  const lostTransfers = Math.min(
    Math.max(0, transfers - (paid - cardPaid)),
    sum([...named("order_cancelled"), ...refunds.seats_lost].filter(isTransfer)),
  );
  return {
    steps: [
      { key: "formOpened", count: formOpened, lost: null, lostPercent: null },
      { key: "placed", count: placed, ...lostSince(formOpened, placed) },
      {
        key: "paymentOpened",
        count: paymentOpened,
        ...lostSince(placed - transfers, paymentOpened),
      },
      {
        key: "paid",
        count: paid,
        ...lostAmong(
          paymentOpened + transfers,
          Math.max(0, paymentOpened - cardPaid) + lostTransfers,
        ),
      },
    ],
    transfers,
    unpaid: { total: unpaid, reasons, open: Math.max(0, unpaid - ended) },
    paid: {
      none: ordersAndSeats(paidWith.none),
      code: ordersAndSeats(paidWith.code),
      member: ordersAndSeats(paidWith.member),
      group: ordersAndSeats(paidWith.group),
    },
    refunds: {
      seats_lost: reasons.seats_lost,
      paid_after_cancellation: sum(refunds.paid_after_cancellation),
      session_cancelled: sum(refunds.session_cancelled),
    },
  };
}

export const ofTraining = (
  events: readonly FunnelEvents[],
  trainingId: number,
): readonly FunnelEvents[] => events.filter(({ properties }) => properties.training === trainingId);

export type TrainingLine = {
  readonly trainingId: number;
  readonly formOpened: number;
  readonly placed: number;
  readonly paid: number;
  readonly unpaid: number;
};

/** One line per training with something counted; most orders first. */
export function funnelByTraining(events: readonly FunnelEvents[]): TrainingLine[] {
  const ids = new Set(
    events.flatMap(({ properties: { training } }) =>
      typeof training === "number" ? [training] : [],
    ),
  );
  return [...ids]
    .map((trainingId) => {
      const { steps, unpaid } = toFunnel(ofTraining(events, trainingId));
      const count = (key: FunnelStep["key"]) => steps.find((step) => step.key === key)?.count ?? 0;
      return {
        trainingId,
        formOpened: count("formOpened"),
        placed: count("placed"),
        paid: count("paid"),
        unpaid: unpaid.total,
      };
    })
    .sort(
      (a, b) => b.placed - a.placed || b.formOpened - a.formOpened || a.trainingId - b.trainingId,
    );
}

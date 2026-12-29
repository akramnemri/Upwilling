import { dayToDate, parisDay, type Day } from "../../commerce";

/**
 * Dates of an order paid by transfer (Task 7.3, ADR-042): calendar days in France. No Payload or Next.js import. Every delay is
 * PROVISIONAL (docs/modules/company-orders.md).
 */

/** The money is due this long before the session at the latest, whatever the payment terms. */
export const DUE_BEFORE_START_DAYS = 5;
/** Seats are kept a little longer than the due day: a transfer takes days, and somebody has to read the bank account. */
export const GRACE_DAYS = 7;
/** Never kept after this long before the session: there must be time to sell them again. */
export const RELEASE_BEFORE_START_DAYS = 2;
/** Less time than this to pay, because the session is near: card only. */
export const MIN_DAYS_TO_PAY = 5;
/** The first reminder, before the due day. */
export const REMIND_BEFORE_DAYS = 3;
/** Unpaid orders by transfer one buyer may have at once: each keeps its seats for weeks. */
export const MAX_AWAITED_TRANSFERS = 3;
/** The buyer's own purchase order number, on the invoice. */
export const MAX_PURCHASE_ORDER_NUMBER = 50;

const DAY_MS = 24 * 60 * 60 * 1000;
/** From noon to noon in UTC, which no clock change moves. */
export const addDays = (day: Day, days: number): Day =>
  parisDay(new Date(dayToDate(day).getTime() + days * DAY_MS));

const earliest = (a: Day, b: Day): Day => (a < b ? a : b);

export type TransferSchedule = {
  /** Last day to pay, as the invoice says. */
  readonly dueOn: Day;
  /** Last day the seats are kept. */
  readonly heldUntil: Day;
};

/** What a company ordering now would get. Null: the session is too near, only a card is quick enough. */
export function transferSchedule(
  now: Date,
  startsAt: Date,
  paymentTermsDays: number,
): TransferSchedule | null {
  const today = parisDay(now);
  const start = parisDay(startsAt);
  const latest = addDays(start, -DUE_BEFORE_START_DAYS);
  if (latest < addDays(today, Math.min(paymentTermsDays, MIN_DAYS_TO_PAY))) {
    return null;
  }
  const dueOn = earliest(addDays(today, paymentTermsDays), latest);
  return {
    dueOn,
    heldUntil: earliest(addDays(dueOn, GRACE_DAYS), addDays(start, -RELEASE_BEFORE_START_DAYS)),
  };
}

/** When the seats are freed: early in the afternoon after the last day, so that a manager can read the account that morning. */
export const releaseMoment = ({ heldUntil }: Pick<TransferSchedule, "heldUntil">): Date =>
  dayToDate(addDays(heldUntil, 1));

export type TransferReminder = "dueSoon" | "late";

/** The reminder an unpaid order calls for today, if it was not sent yet. After a long outage, only the one still true. */
export function transferReminder(
  order: {
    dueOn: Day;
    orderedOn: Day;
    remindedDueSoon: boolean;
    remindedLate: boolean;
  },
  today: Day,
): TransferReminder | null {
  const { dueOn } = order;
  if (today > dueOn) {
    return order.remindedLate ? null : "late";
  }
  const from = addDays(dueOn, -REMIND_BEFORE_DAYS);
  // Ordered that day or later: they have just been told.
  return today >= from && order.orderedOn < from && !order.remindedDueSoon ? "dueSoon" : null;
}

/** « 1 350,00 € » or « 1350.5 », as a manager types it, in cents. Null when it is not an amount. */
export function parseEuros(typed: string): number | null {
  const cleaned = typed.replace(/[\s€]/gu, "").replace(",", ".");
  const parts = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(cleaned);
  return parts === null ? null : Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"));
}

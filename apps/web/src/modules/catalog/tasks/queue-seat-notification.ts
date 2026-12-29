import type { PayloadRequest } from "payload";

/** What a participant is told about their reservation (texts: `seat-emails.ts`). */
export const SEAT_MESSAGES = [
  "held",
  "waitlisted",
  "offered",
  "expired",
  "sessionCancelled",
] as const;
export type SeatMessage = (typeof SEAT_MESSAGES)[number];

export const SEAT_NOTIFICATION_TASK = "seatNotification";

/**
 * Queues an email about a reservation, in the caller's transaction. The job holds the reservation's number and nothing
 * about the person: their address is read when the email is sent.
 */
export async function queueSeatNotification(
  req: PayloadRequest,
  reservationId: number,
  message: SeatMessage,
): Promise<void> {
  await req.payload.jobs.queue({
    task: SEAT_NOTIFICATION_TASK,
    input: { reservationId, message },
    req,
  });
}

/**
 * What the buyer of a company order is told (texts: `company-order-emails.ts`). `transferToCheck` goes to the academy instead: the
 * money may be on its account.
 */
export const COMPANY_ORDER_MESSAGES = [
  "confirmed",
  "seatsLost",
  "sessionCancelled",
  "sessionCancelledToRefund",
  "transferDueSoon",
  "transferLate",
  "transferToCheck",
] as const;
export type CompanyOrderMessage = (typeof COMPANY_ORDER_MESSAGES)[number];

export const COMPANY_ORDER_NOTICE_TASK = "companyOrderNotice";

/** Same rules as above: in the caller's transaction, and a number only. */
export async function queueCompanyOrderNotice(
  req: PayloadRequest,
  companyOrderId: number,
  message: CompanyOrderMessage,
): Promise<void> {
  await req.payload.jobs.queue({
    task: COMPANY_ORDER_NOTICE_TASK,
    input: { companyOrderId, message },
    req,
  });
}

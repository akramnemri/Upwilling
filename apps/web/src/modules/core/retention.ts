/**
 * How long personal data is kept, in one place (Task 9.1, DA-09). The worker applies these once a day (`jobs/daily-steps.ts`). What each
 * line covers, what is never deleted, and what still waits for an answer: docs/analytics/retention.md.
 *
 * Every period is PROVISIONAL: the PO, the accountant and the lawyer decide. No Payload or Next.js import.
 */

export const RETENTION_DAYS = {
  /** Failed background jobs; an email job holds an address. */
  failedJobs: 90,
  /** An account whose email address was never confirmed: nobody could ever log in with it. */
  unconfirmedAccounts: 30,
  /** Name and email address of a donor who did not pay. */
  unpaidDonors: 30,
  /** Company, contact and participants of an order nobody paid. */
  unpaidCompanyOrders: 30,
  /** Access to a course that is over, and was never opened or lost its account. */
  unusedEnrollments: 30,
} as const;

export const RETENTION_MONTHS = {
  /** Events and page counters: enough to compare a month with the same month a year earlier. */
  analytics: 13,
  /** Messages, applications and company requests. */
  formSubmissions: 12,
  /** Lessons opened and finished, after the last access to the course ended. */
  lessonProgress: 12,
  /** Who started a membership and never paid it. NOT APPLIED until the PO confirms (`WAITING_STEPS`). */
  unpaidMemberships: 12,
  /** Who asked for a seat and never had it, after the end of the session. NOT APPLIED until the PO confirms. */
  unusedReservations: 12,
  /** An invitation to a course, without an end, that nobody opened. */
  forgottenInvitations: 12,
} as const;

/** The most rows one step of the worker handles in a day. What is left waits for the next one. */
export const MAX_ERASED_PER_RUN = 500;

/** The same day and hour some months ago; the last day of that month when the day does not exist. */
export function monthsAgo(now: Date, months: number): Date {
  const moved = new Date(now);
  moved.setUTCMonth(moved.getUTCMonth() - months);
  if (moved.getUTCDate() !== now.getUTCDate()) {
    moved.setUTCDate(0);
  }
  return moved;
}

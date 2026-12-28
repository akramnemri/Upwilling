/**
 * Public sessions, seats and waitlist (Task 6.2; AC-05, AC-06): states, transitions and delays. No Payload or
 * Next.js import: collections, services, pages and tests share it. Delays are PROVISIONAL (docs/sessions.md).
 */

/** `draft` is invisible; `cancelled` is final and frees everybody. */
export const SESSION_STATUSES = ["draft", "open", "cancelled"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const SESSION_STATUS_LABELS: Readonly<Record<SessionStatus, string>> = {
  draft: "Brouillon (invisible sur le site)",
  open: "Ouverte aux réservations",
  cancelled: "Annulée (définitif)",
};

export const RESERVATION_STATUSES = [
  "held",
  "waitlisted",
  "offered",
  "confirmed",
  "released",
  "expired",
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const RESERVATION_STATUS_LABELS: Readonly<Record<ReservationStatus, string>> = {
  held: "En attente de paiement",
  waitlisted: "Sur liste d’attente",
  offered: "Place proposée, en attente de paiement",
  confirmed: "Confirmée",
  released: "Annulée",
  expired: "Expirée",
};

/**
 * 02_CODING_STANDARDS.md §14. A seat kept without payment ends `expired`; one given up by the participant, or by the
 * academy cancelling the session, ends `released`. Both are final: reserving again creates a new reservation.
 */
const TRANSITIONS: Readonly<Record<ReservationStatus, readonly ReservationStatus[]>> = {
  held: ["confirmed", "released", "expired"],
  waitlisted: ["offered", "released"],
  offered: ["confirmed", "released", "expired"],
  confirmed: ["released"],
  released: [],
  expired: [],
};

export function canMove(from: ReservationStatus, to: ReservationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Waiting for payment until `expiresAt`. */
export const PENDING_PAYMENT = ["held", "offered"] as const satisfies readonly ReservationStatus[];
/** These use up the session's capacity. */
export const SEAT_TAKEN = [
  ...PENDING_PAYMENT,
  "confirmed",
] as const satisfies readonly ReservationStatus[];
/** One of these per person and session at most: also a unique index (migration). */
export const ACTIVE = [...SEAT_TAKEN, "waitlisted"] as const satisfies readonly ReservationStatus[];

export function isPendingPayment(status: ReservationStatus): boolean {
  return (PENDING_PAYMENT as readonly ReservationStatus[]).includes(status);
}

const HOUR_MS = 60 * 60 * 1000;
/** How long a seat waits for its payment. */
export const HOLD_MS = 24 * HOUR_MS;
/** Longer than a hold: the person learns about their seat by email. */
export const OFFER_MS = 48 * HOUR_MS;

export const MAX_CAPACITY = 500;

/** Reservations close when the session starts, so no seat stays pending beyond that moment. */
export function pendingUntil(delayMs: number, startsAt: Date, now: Date): Date {
  return new Date(Math.min(now.getTime() + delayMs, startsAt.getTime()));
}

export const RESERVATIONS_PATH = "/compte/reservations";

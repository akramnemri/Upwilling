/**
 * Access of a person to an online course (Task 8.2; AC-03, AC-13): states and delays. No Payload or Next.js import: shared by
 * the collection, the services, the pages and the tests. Delays are PROVISIONAL (ADR-035).
 */
import { RETENTION_DAYS } from "../../core/retention";

/**
 * - `invited`: the personal link was sent, nobody opened the access yet;
 * - `active`: tied to an account. The dates still decide at every request (services/course-access.ts);
 * - `ended`: the end has passed. A manager may move it later, which opens the access again;
 * - `withdrawn`: taken back by a manager, or because the order was undone. Final.
 */
export const ENROLLMENT_STATUSES = ["invited", "active", "ended", "withdrawn"] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

export const ENROLLMENT_STATUS_LABELS: Readonly<Record<EnrollmentStatus, string>> = {
  invited: "Invitation envoyée",
  active: "Accès ouvert",
  ended: "Terminé",
  withdrawn: "Accès retiré",
};

export const ENROLLMENT_ORIGINS = [
  { value: "manager", label: "Ajout par l’académie" },
  { value: "order", label: "Commande d’entreprise" },
] as const;

/** The state that follows from the facts, for an access nobody withdrew. */
export function stateAt(
  facts: { endsAt: Date | null; claimed: boolean; hasLearner: boolean },
  now: Date,
): Exclude<EnrollmentStatus, "withdrawn"> {
  // The end itself is already outside. Opened once and without an account: that account was deleted.
  if ((facts.endsAt !== null && facts.endsAt <= now) || (facts.claimed && !facts.hasLearner)) {
    return "ended";
  }
  return facts.claimed ? "active" : "invited";
}

/** How long a personal link works. A manager can send a new one. */
export const LINK_LIFETIME_DAYS = 30;
/** An access given by an order ends this long after the end of the session. */
export const ORDER_ACCESS_MONTHS = 12;
/** An access that is over and was never opened, or whose account was deleted, is erased after this. */
export const UNUSED_RETENTION_DAYS = RETENTION_DAYS.unusedEnrollments;

const DAY_MS = 24 * 60 * 60 * 1000;
export const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);

/** Same day and hour, `months` later; the last day of the month when that day does not exist. */
export function addMonths(date: Date, months: number): Date {
  const moved = new Date(date);
  moved.setUTCDate(1);
  moved.setUTCMonth(moved.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(moved.getUTCFullYear(), moved.getUTCMonth() + 1, 0),
  ).getUTCDate();
  moved.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return moved;
}

/** « Mes formations ». */
export const COURSES_PATH = "/compte/cours";
/** Where the personal link leads: it puts the secret away, then shows CLAIM_PATH (server/pending-link.ts). */
export const CLAIM_LINK_PATH = `${COURSES_PATH}/lien`;
/** The page that opens the access. Its address holds no secret. */
export const CLAIM_PATH = `${COURSES_PATH}/acces`;
/** Tells the page that follows that the access has just been opened. It only chooses the wording. */
export const OPENED_PARAM = "acces-ouvert";
export const courseHref = (courseId: number): string => `${COURSES_PATH}/${String(courseId)}`;
export const lessonHref = (lessonId: number): string => `${COURSES_PATH}/lecon/${String(lessonId)}`;
export const courseFileHref = (fileId: number): string =>
  `${COURSES_PATH}/fichier/${String(fileId)}`;

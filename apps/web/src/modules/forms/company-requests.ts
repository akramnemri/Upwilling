/**
 * Steps of an in-company training request (Task 6.3, AC-07). No Payload or Next.js import: the collection and the
 * tests share it. PROVISIONAL: PO to confirm the steps (docs/requests.md).
 */
import type { SubmissionStatus } from "./definitions";

export const REQUEST_STATUSES = ["new", "quoteSent", "accepted", "refused"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_STATUS_LABELS: Readonly<Record<RequestStatus, string>> = {
  new: "Nouvelle",
  quoteSent: "Devis envoyé",
  accepted: "Acceptée",
  refused: "Refusée",
};

/**
 * Forward: a quote, then the company's answer; a request can also be refused without a quote. Each step can be undone
 * by going back one step, since nothing (invoice, email) follows from it yet.
 */
const TRANSITIONS: Readonly<Record<RequestStatus, readonly RequestStatus[]>> = {
  new: ["quoteSent", "refused"],
  quoteSent: ["accepted", "refused", "new"],
  accepted: ["quoteSent"],
  refused: ["quoteSent", "new"],
};

/** Staying on the same step is always fine: the admin sends the whole form back at each save. */
export function canMoveRequest(from: RequestStatus, to: RequestStatus): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

/** What the staff read when a step is refused. */
export function requestMoveRefused(from: RequestStatus): string {
  const next = TRANSITIONS[from].map((status) => `« ${REQUEST_STATUS_LABELS[status]} »`);
  return `Depuis « ${REQUEST_STATUS_LABELS[from]} », étapes possibles : ${next.join(", ")}.`;
}

/** The follow-up shared by every kind of message, so one filter finds everything still to be handled. */
const FOLLOW_UP: Readonly<Record<RequestStatus, SubmissionStatus>> = {
  new: "new",
  quoteSent: "inProgress",
  accepted: "done",
  refused: "done",
};

export function followUpOf(status: RequestStatus): SubmissionStatus {
  return FOLLOW_UP[status];
}

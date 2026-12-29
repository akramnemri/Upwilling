/**
 * Review of a course before its publication (Task 8.4, ADR-039). Free of Payload and Next.js imports: shared by the
 * collections, the admin's screens and the tests.
 */

/** One line of the review: a comment, or a step that changes the state of the course. */
export const REVIEW_KINDS = [
  { value: "comment", label: "Commentaire" },
  { value: "submitted", label: "Envoyé en relecture" },
  { value: "resumed", label: "Préparation reprise" },
  { value: "changesRequested", label: "Modifications demandées" },
  { value: "published", label: "Publié" },
] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number]["value"];

export const REVIEW_SIDES = [
  { value: "academy", label: "Académie" },
  { value: "trainer", label: "Formateur ou formatrice" },
] as const;

export const REVIEW_STATES = [
  { value: "draft", label: "Brouillon" },
  { value: "submitted", label: "À relire" },
  { value: "changesRequested", label: "Modifications demandées" },
  { value: "published", label: "Publié" },
] as const;
export type ReviewState = (typeof REVIEW_STATES)[number]["value"];

export const MAX_REVIEW_MESSAGE = 2000;

const labelIn = (list: readonly { value: string; label: string }[], value: string): string =>
  list.find((entry) => entry.value === value)?.label ?? value;

export const reviewKindLabel = (kind: ReviewKind): string => labelIn(REVIEW_KINDS, kind);
export const reviewStateLabel = (state: ReviewState): string => labelIn(REVIEW_STATES, state);
export const reviewSideLabel = (side: string): string => labelIn(REVIEW_SIDES, side);

/** The state follows from the last step; a course taken offline by the academy is a draft again. */
export function reviewStateOf(lastStep: ReviewKind | undefined, online: boolean): ReviewState {
  switch (lastStep) {
    case "submitted":
    case "changesRequested":
      return lastStep;
    case "published":
      return online ? "published" : "draft";
    default:
      return "draft";
  }
}

const moment = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});
export const formatReviewDate = (value: string): string => moment.format(new Date(value));

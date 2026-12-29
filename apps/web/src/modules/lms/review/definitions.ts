import { withFirstOfMonth } from "../../../lib/french-date";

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

/** Something to complete before a course goes online, and where (review/completeness.ts). */
export type CourseGap = {
  readonly kind: "course" | "module" | "lesson";
  readonly id: number;
  readonly title: string | null | undefined;
  /** Whole sentences, in French. */
  readonly problems: readonly string[];
  /** Only the academy can do it: it does not hold up a submission. */
  readonly byAcademy: boolean;
};

const titled = (title: CourseGap["title"]): string =>
  title === null || title === undefined || title === "" ? "sans titre" : `« ${title} »`;

/** « leçon « Allumer une LED » »; for the course itself, what is missing. */
export function gapName({ kind, title, problems }: CourseGap): string {
  switch (kind) {
    case "course":
      return problems.map((problem) => problem.replace(/\.$/, "")).join(", ");
    case "module":
      return `module ${titled(title)}`;
    case "lesson":
      return `leçon ${titled(title)}`;
  }
}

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
export const formatReviewDate = (value: string): string =>
  withFirstOfMonth(moment.format(new Date(value)));

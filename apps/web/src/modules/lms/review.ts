/**
 * Review workflow of a course (AC-19, AC-20; Essai 5). Pure rules, tested without a database.
 *
 * The four states of the roadmap map to two Payload fields: `submitted`, `changesRequested` and `approved` are
 * values of `reviewStatus`; "published" is Payload's own `_status`, so the two can never disagree about what
 * learners see.
 */
export const REVIEW_STATES = ["draft", "submitted", "changesRequested", "approved"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** `author`: trainers and site editors. `publisher`: site managers and super admins. */
export type ReviewActor = "author" | "publisher";

const AUTHOR_MOVES: Record<ReviewState, readonly ReviewState[]> = {
  draft: ["submitted"],
  submitted: ["draft"], // withdraw
  changesRequested: ["submitted"],
  approved: ["draft"], // start a new version: the approval no longer covers it
};

const PUBLISHER_MOVES: Record<ReviewState, readonly ReviewState[]> = {
  draft: ["submitted"],
  submitted: ["draft", "changesRequested", "approved"],
  changesRequested: ["submitted"],
  approved: ["draft", "changesRequested"],
};

/** Content may change in these states only; elsewhere a reviewer is reading, or has approved, what is there. */
export const isEditableState = (state: ReviewState): boolean =>
  state === "draft" || state === "changesRequested";

export type ReviewChange = {
  actor: ReviewActor;
  from: ReviewState;
  to: ReviewState;
  publishing: boolean;
  note: string | null | undefined;
};

/** The French message to show when a save is refused, or null when it is allowed. */
export function reviewProblem({ actor, from, to, publishing, note }: ReviewChange): string | null {
  const moves = actor === "publisher" ? PUBLISHER_MOVES : AUTHOR_MOVES;
  if (from !== to && !moves[from].includes(to)) {
    return "Ce changement d'état de relecture n'est pas possible.";
  }
  if (actor === "author" && from === to && !isEditableState(from)) {
    return from === "submitted"
      ? "Ce cours est en relecture. Repassez-le en brouillon pour le modifier."
      : "Ce cours est validé. Repassez-le en brouillon pour préparer une nouvelle version.";
  }
  if (to === "changesRequested" && from !== to && (note ?? "").trim() === "") {
    return "Expliquez les modifications demandées dans le commentaire de relecture.";
  }
  if (publishing && actor !== "publisher") {
    return "Seul un responsable du site peut publier un cours.";
  }
  if (publishing && to !== "approved") {
    return "Un cours doit être validé avant d'être publié.";
  }
  return null;
}

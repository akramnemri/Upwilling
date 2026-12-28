/**
 * What the public forms ask and keep (Task 5.4, CB-07). No Payload or Next.js import here: the collection, the server
 * action, the browser forms and the tests all use these values. Purposes and retention of each field:
 * docs/modules/forms.md.
 */
import type { TenantSlug } from "../core";

export const FORM_KINDS = ["contact", "volunteer"] as const;
export type FormKind = (typeof FORM_KINDS)[number];

export const FORM_KIND_LABELS: Readonly<Record<FormKind, string>> = {
  contact: "Contact",
  volunteer: "Candidature bénévole",
};

/** The sites that offer each form: volunteering concerns the association only. */
const FORM_SITES: Readonly<Record<FormKind, readonly TenantSlug[]>> = {
  contact: ["upwilling", "careerboost"],
  volunteer: ["careerboost"],
};

export function siteOffersForm(tenant: TenantSlug, kind: FormKind): boolean {
  return FORM_SITES[kind].includes(tenant);
}

export const FORM_PATHS: Readonly<Record<FormKind, string>> = {
  contact: "/contact",
  volunteer: "/benevolat",
};

/** Where the staff are with a message; they may move it freely between the three. */
export const SUBMISSION_STATUSES = ["new", "inProgress", "done"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_STATUS_LABELS: Readonly<Record<SubmissionStatus, string>> = {
  new: "Nouveau",
  inProgress: "En cours",
  done: "Traité",
};

type Option<T extends string> = { readonly value: T; readonly label: string };

/** Provisional lists (PO to confirm). Changing a value needs a migration; changing a label does not. */
export const VOLUNTEER_INTERESTS = [
  "mentoring",
  "events",
  "communication",
  "admin",
  "other",
] as const;
export type VolunteerInterest = (typeof VOLUNTEER_INTERESTS)[number];

export const VOLUNTEER_INTEREST_OPTIONS: readonly Option<VolunteerInterest>[] = [
  { value: "mentoring", label: "Accompagnement et mentorat" },
  { value: "events", label: "Organisation d’événements" },
  { value: "communication", label: "Communication" },
  { value: "admin", label: "Gestion et administratif" },
  { value: "other", label: "Autre" },
];

export const VOLUNTEER_AVAILABILITIES = ["occasional", "monthly", "weekly"] as const;
export type VolunteerAvailability = (typeof VOLUNTEER_AVAILABILITIES)[number];

export const VOLUNTEER_AVAILABILITY_OPTIONS: readonly Option<VolunteerAvailability>[] = [
  { value: "occasional", label: "Ponctuellement" },
  { value: "monthly", label: "Quelques heures par mois" },
  { value: "weekly", label: "Quelques heures par semaine" },
];

/**
 * How long a message is kept after it was received, whatever its status; the worker then deletes it.
 * PROVISIONAL: PO/legal to confirm. The privacy notice under the forms shows this value.
 */
export const SUBMISSION_RETENTION_MONTHS = 12;

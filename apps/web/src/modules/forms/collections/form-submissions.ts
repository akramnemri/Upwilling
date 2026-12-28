import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionConfig,
  type Field,
  type FieldAccess,
} from "payload";

import type { FormSubmission } from "../../../payload-types";
import { hiddenFromNonStaff, nobody, siteRole } from "../../core";
import { messageStaff } from "../access";
import {
  canMoveRequest,
  followUpOf,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUSES,
  requestMoveRefused,
} from "../company-requests";
import {
  FORM_KIND_LABELS,
  FORM_KINDS,
  SUBMISSION_RETENTION_MONTHS,
  SUBMISSION_STATUS_LABELS,
  SUBMISSION_STATUSES,
  VOLUNTEER_AVAILABILITY_OPTIONS,
  VOLUNTEER_INTEREST_OPTIONS,
  type FormKind,
} from "../definitions";

/** What the visitor wrote is evidence of their request: staff read it, nobody edits it. */
const asReceived = {
  access: { create: () => false, update: () => false },
  admin: { readOnly: true },
} as const;

const isKind =
  (...kinds: readonly FormKind[]) =>
  (data: Partial<Record<string, unknown>>) =>
    kinds.some((kind) => data.kind === kind);

const onlyFor = (...kinds: readonly FormKind[]) => ({
  ...asReceived.admin,
  condition: isKind(...kinds),
});

// None of these is `required`: the form's validation (validation.ts) requires them on the only way in, and
// anonymising a message empties them.
const receivedFields: Field[] = [
  { name: "name", label: "Nom", type: "text", ...asReceived },
  { name: "email", label: "Adresse e-mail", type: "email", index: true, ...asReceived },
  {
    name: "phone",
    label: "Téléphone",
    type: "text",
    ...asReceived,
    admin: onlyFor("volunteer", "inCompanyRequest"),
  },
  {
    name: "company",
    label: "Entreprise",
    type: "text",
    ...asReceived,
    admin: onlyFor("inCompanyRequest"),
  },
  {
    name: "participants",
    label: "Nombre de personnes à former",
    type: "number",
    ...asReceived,
    admin: onlyFor("inCompanyRequest"),
  },
  {
    // Empty when the company has not chosen one, or when the training was deleted since.
    name: "training",
    label: "Formation souhaitée",
    type: "relationship",
    relationTo: "trainings",
    ...asReceived,
    admin: onlyFor("inCompanyRequest"),
  },
  { name: "subject", label: "Objet", type: "text", ...asReceived, admin: onlyFor("contact") },
  {
    name: "interests",
    label: "Domaines",
    type: "select",
    hasMany: true,
    options: VOLUNTEER_INTEREST_OPTIONS.map((option) => ({ ...option })),
    ...asReceived,
    admin: onlyFor("volunteer"),
  },
  {
    name: "availability",
    label: "Disponibilité",
    type: "select",
    options: VOLUNTEER_AVAILABILITY_OPTIONS.map((option) => ({ ...option })),
    ...asReceived,
    admin: onlyFor("volunteer"),
  },
  { name: "message", label: "Message", type: "textarea", ...asReceived },
];

/** « Suivi » is set by hand, except on a company request, where it follows the step. */
const followUpIsFree: FieldAccess<FormSubmission> = ({ doc }) => doc?.kind !== "inCompanyRequest";

/**
 * Keeps a company request on its steps (company-requests.ts), and « Suivi » in line with them, whoever saves. Other
 * messages have no such steps.
 */
const followRequestSteps: CollectionBeforeChangeHook<FormSubmission> = ({ data, originalDoc }) => {
  if ((originalDoc?.kind ?? data.kind) !== "inCompanyRequest") {
    return { ...data, requestStatus: null };
  }
  const from = originalDoc?.requestStatus ?? "new";
  const to = data.requestStatus ?? from;
  if (!canMoveRequest(from, to)) {
    // Public: the admin shows this sentence, where a ValidationError would only name the field.
    throw new APIError(requestMoveRefused(from), 400, undefined, true);
  }
  return { ...data, requestStatus: to, status: followUpOf(to) };
};

/**
 * Messages received through the public forms (Tasks 5.4, 6.3; CB-07, AC-07): personal data of one site, tenant-scoped by the
 * multi-tenant plugin. Never readable or creatable by a visitor, a public account or a trainer: only the form's
 * server action writes here, as the system, after its checks (services/submissions.ts). Staff see their own site's
 * messages and change the handling status, nothing else; company requests are for the site's managers only (access.ts).
 */
export const FormSubmissions: CollectionConfig = {
  slug: "form-submissions",
  labels: { singular: "Message reçu", plural: "Messages reçus" },
  disableDuplicate: true,
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "name",
    defaultColumns: ["name", "kind", "status", "createdAt"],
    description:
      "Demandes envoyées depuis les formulaires du site. " +
      `Chaque message est supprimé automatiquement ${SUBMISSION_RETENTION_MONTHS} mois après sa réception.`,
  },
  defaultSort: "-createdAt",
  access: {
    read: messageStaff,
    create: nobody,
    update: messageStaff,
    delete: siteRole("manager"),
  },
  hooks: { beforeChange: [followRequestSteps] },
  fields: [
    {
      name: "status",
      label: "Suivi",
      type: "select",
      required: true,
      defaultValue: "new",
      index: true,
      options: SUBMISSION_STATUSES.map((value) => ({
        value,
        label: SUBMISSION_STATUS_LABELS[value],
      })),
      access: { update: followUpIsFree },
      admin: { position: "sidebar" },
    },
    {
      // Company requests only, empty for the others (followRequestSteps).
      name: "requestStatus",
      label: "Étape de la demande",
      type: "select",
      index: true,
      options: REQUEST_STATUSES.map((value) => ({ value, label: REQUEST_STATUS_LABELS[value] })),
      admin: {
        position: "sidebar",
        isClearable: false,
        condition: isKind("inCompanyRequest"),
        description:
          "Nouvelle → Devis envoyé → Acceptée ou Refusée. Une demande peut aussi être refusée sans devis. " +
          "Pour corriger une erreur, revenez à l’étape précédente.",
      },
    },
    {
      name: "kind",
      label: "Formulaire",
      type: "select",
      required: true,
      options: FORM_KINDS.map((value) => ({ value, label: FORM_KIND_LABELS[value] })),
      ...asReceived,
      admin: { readOnly: true, position: "sidebar" },
    },
    ...receivedFields,
    {
      name: "anonymizedAt",
      label: "Anonymisé le",
      type: "date",
      ...asReceived,
      admin: {
        readOnly: true,
        position: "sidebar",
        condition: (data) => Boolean(data.anonymizedAt),
      },
    },
    {
      // Duplicate protection (services/submissions.ts): a keyed hash, unique in the database, never shown.
      name: "dedupeKey",
      type: "text",
      unique: true,
      hidden: true,
      access: { create: () => false, read: () => false, update: () => false },
    },
  ],
};

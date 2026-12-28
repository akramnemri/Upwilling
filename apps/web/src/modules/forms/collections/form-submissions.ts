import type { CollectionConfig, Field } from "payload";

import { hiddenFromNonStaff, nobody, siteRole } from "../../core";
import {
  FORM_KIND_LABELS,
  FORM_KINDS,
  SUBMISSION_RETENTION_MONTHS,
  SUBMISSION_STATUS_LABELS,
  SUBMISSION_STATUSES,
  VOLUNTEER_AVAILABILITY_OPTIONS,
  VOLUNTEER_INTEREST_OPTIONS,
} from "../definitions";

/** What the visitor wrote is evidence of their request: staff read it, nobody edits it. */
const asReceived = {
  access: { create: () => false, update: () => false },
  admin: { readOnly: true },
} as const;

const onlyFor = (kind: (typeof FORM_KINDS)[number]) => ({
  ...asReceived.admin,
  condition: (data: Partial<Record<string, unknown>>) => data.kind === kind,
});

// None of these is `required`: the form's validation (validation.ts) requires them on the only way in, and
// anonymising a message empties them.
const receivedFields: Field[] = [
  { name: "name", label: "Nom", type: "text", ...asReceived },
  { name: "email", label: "Adresse e-mail", type: "email", index: true, ...asReceived },
  { name: "phone", label: "Téléphone", type: "text", ...asReceived, admin: onlyFor("volunteer") },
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

/**
 * Messages received through the public forms (Task 5.4, CB-07): personal data of one site, tenant-scoped by the
 * multi-tenant plugin. Never readable or creatable by a visitor, a public account or a trainer: only the form's
 * server action writes here, as the system, after its checks (services/submissions.ts). Staff see their own site's
 * messages and change the handling status, nothing else.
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
      "Demandes de contact et candidatures bénévoles envoyées depuis le site. " +
      `Chaque message est supprimé automatiquement ${SUBMISSION_RETENTION_MONTHS} mois après sa réception.`,
  },
  defaultSort: "-createdAt",
  access: {
    read: siteRole("editor"),
    create: nobody,
    update: siteRole("editor"),
    delete: siteRole("manager"),
  },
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
      admin: { position: "sidebar" },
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

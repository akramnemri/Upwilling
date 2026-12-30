import type { CollectionConfig, DateField } from "payload";

import { nobody } from "../../core";
import { managersOnly, readCoursePart } from "../access";
import {
  ENROLLMENT_ORIGINS,
  ENROLLMENT_STATUS_LABELS,
  ENROLLMENT_STATUSES,
  LINK_LIFETIME_DAYS,
} from "../enrollments/definitions";
import { applyEnrollmentRules, sendInvitation } from "../enrollments/hooks";
import { academyOnly, inWritableCourse } from "../hooks";
import { countAccess } from "../services/learning-events";
import { ADMIN_GROUP } from "./fields";

const PARIS = "Europe/Paris";
const parisDate = (name: string, label: string, description: string): DateField => ({
  name,
  label,
  type: "date",
  timezone: {
    defaultTimezone: PARIS,
    supportedTimezones: [{ label: "Heure de Paris", value: PARIS }],
  },
  admin: { date: { pickerAppearance: "dayAndTime", timeIntervals: 15 }, description },
});

/** Set by the server only: whatever a request sends for it is ignored. */
const serverOnly = { create: () => false, update: () => false };
const secret = { ...serverOnly, read: () => false };

/**
 * Who may follow which online course, and when (Task 8.2; ADR-035). Made for an email address; the personal link sent there
 * ties it to an account. Managers write here, trainers read those of their courses, and the learner's own rights come from
 * services/course-access.ts. Personal data: see docs/modules/lms.md.
 */
export const Enrollments: CollectionConfig = {
  slug: "enrollments",
  labels: { singular: "Accès à un cours", plural: "Accès aux cours" },
  disableDuplicate: true,
  defaultSort: "-createdAt",
  admin: {
    group: ADMIN_GROUP,
    useAsTitle: "email",
    defaultColumns: ["email", "course", "status", "startsAt", "endsAt", "origin"],
    description:
      "Ajoutez l’adresse d’une personne : elle reçoit un lien personnel, à ouvrir une fois connectée avec cette adresse. Pour prolonger un accès, changez sa fin. Pour l’arrêter, choisissez « Accès retiré ».",
  },
  access: {
    read: readCoursePart,
    create: managersOnly,
    update: managersOnly,
    // Withdrawn, not deleted: it says who had access. Old unused ones are erased by the worker.
    delete: nobody,
  },
  hooks: {
    beforeValidate: [academyOnly, inWritableCourse],
    beforeChange: [applyEnrollmentRules],
    afterChange: [sendInvitation, countAccess],
  },
  fields: [
    {
      name: "email",
      label: "Adresse e-mail de la personne",
      type: "email",
      required: true,
      index: true,
      admin: {
        description:
          "Son compte doit utiliser cette adresse. Une correction envoie un nouveau lien ; elle n’est plus possible une fois l’accès ouvert.",
      },
    },
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      required: true,
      index: true,
      // The access rules rely on it.
      access: { update: () => false },
      admin: { description: "Ne change plus ensuite. La personne ne voit que ce qui est publié." },
    },
    parisDate("startsAt", "Début (heure de Paris)", "Vide : tout de suite."),
    parisDate(
      "endsAt",
      "Fin (heure de Paris)",
      "L’accès s’arrête à cette heure. Vide : sans fin. Une fin repoussée rouvre un accès terminé.",
    ),
    {
      name: "resendLink",
      label: "Envoyer un nouveau lien à l’enregistrement",
      type: "checkbox",
      virtual: true,
      // Always answered as not ticked: the page kept the tick after saving, and the next save replaced the link just sent.
      hooks: { afterRead: [() => false] },
      admin: {
        // Payload greys out a virtual field unless told otherwise, and this one is there to be ticked.
        readOnly: false,
        condition: (data) => data.status === "invited" && data.id !== undefined,
        description: `Un lien fonctionne ${String(LINK_LIFETIME_DAYS)} jours. Le nouveau remplace l’ancien.`,
      },
    },
    {
      name: "status",
      label: "État",
      type: "select",
      required: true,
      defaultValue: "invited",
      index: true,
      options: ENROLLMENT_STATUSES.map((value) => ({
        value,
        label: ENROLLMENT_STATUS_LABELS[value],
      })),
      // Worked out when added; afterwards « Accès retiré » is the only choice (enrollments/hooks.ts).
      access: { create: () => false },
      admin: {
        position: "sidebar",
        description:
          "Suit le lien et les dates. Seul choix possible : « Accès retiré », définitif.",
      },
    },
    {
      name: "origin",
      label: "Origine",
      type: "select",
      required: true,
      defaultValue: "manager",
      options: [...ENROLLMENT_ORIGINS],
      access: serverOnly,
      admin: { position: "sidebar" },
    },
    {
      name: "companyOrder",
      label: "Commande",
      type: "relationship",
      relationTo: "company-orders",
      index: true,
      access: serverOnly,
      admin: { position: "sidebar", condition: (data) => data.origin === "order" },
    },
    {
      name: "claimedAt",
      label: "Accès ouvert le",
      type: "date",
      access: serverOnly,
      admin: { position: "sidebar", date: { pickerAppearance: "dayAndTime" } },
    },
    {
      // Emptied when the account is deleted. Hidden: managers may not read accounts, the address says who it is.
      name: "learner",
      label: "Compte",
      type: "relationship",
      relationTo: "users",
      index: true,
      access: serverOnly,
      admin: { hidden: true },
    },
    {
      name: "linkExpiresAt",
      label: "Lien valable jusqu’au",
      type: "date",
      access: serverOnly,
      admin: {
        position: "sidebar",
        date: { pickerAppearance: "dayAndTime" },
        condition: (data) => data.status === "invited",
      },
    },
    {
      // Never the link itself, only its fingerprint (enrollments/token.ts).
      name: "tokenHash",
      type: "text",
      unique: true,
      access: secret,
      admin: { hidden: true },
    },
  ],
};

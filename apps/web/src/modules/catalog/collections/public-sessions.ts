import {
  APIError,
  ValidationError,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type CollectionConfig,
  type DateField,
} from "payload";

import type { PublicSession } from "../../../payload-types";
import { hiddenFromNonStaff } from "../../core";
import { catalogStaff, refuseOtherSites, visibleSessionsOrCatalogStaff } from "../access";
import { countTakenSeats, lockSession, releaseEverybody, settleSession } from "../services/seats";
import { MAX_CAPACITY, SESSION_STATUS_LABELS, SESSION_STATUSES } from "../sessions/definitions";
import { SESSION_TIME_ZONE } from "../sessions/session-dates";

/** Typed and read on Paris time in the admin, wherever the editor's computer is; stored in UTC. */
const parisDate = (name: string, label: string): DateField => ({
  name,
  label,
  type: "date",
  required: true,
  timezone: {
    defaultTimezone: SESSION_TIME_ZONE,
    supportedTimezones: [{ label: "Heure de Paris", value: SESSION_TIME_ZONE }],
  },
  admin: { date: { pickerAppearance: "dayAndTime", timeIntervals: 15 } },
});

const refuse = (path: string, message: string) =>
  new ValidationError({ collection: "public-sessions", errors: [{ path, message }] });

/** Rules that depend on the reservations: checked with the session locked, so none can slip in meanwhile. */
const protectReservations: CollectionBeforeChangeHook<PublicSession> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== "update" || originalDoc === undefined) {
    return data;
  }
  const session = await lockSession(req, originalDoc.id);
  const status = data.status ?? session?.status;
  if (session?.status === "cancelled" && status !== "cancelled") {
    throw refuse("status", "Une session annulée ne peut pas être rouverte. Créez-en une nouvelle.");
  }
  if (status === "cancelled") {
    return data;
  }
  const taken = await countTakenSeats(req, originalDoc.id);
  if (status === "draft" && taken > 0) {
    throw refuse(
      "status",
      "Des places sont déjà réservées. Pour arrêter cette session, choisissez « Annulée ».",
    );
  }
  if ((data.capacity ?? originalDoc.capacity) < taken) {
    throw refuse(
      "capacity",
      `${taken} places sont déjà prises : le nombre de places ne peut pas être inférieur.`,
    );
  }
  return data;
};

/** More seats go to the waitlist at once; a cancelled session frees everybody. Same transaction as the edit. */
const updateReservations: CollectionAfterChangeHook<PublicSession> = async ({
  doc,
  operation,
  req,
}) => {
  if (operation === "update") {
    const session = await lockSession(req, doc.id);
    if (session?.status === "cancelled") {
      await releaseEverybody(req, session.id);
    } else if (session !== null) {
      await settleSession(req, session, new Date());
    }
  }
  return doc;
};

const keepReservations: CollectionBeforeDeleteHook = async ({ id, req }) => {
  await lockSession(req, Number(id));
  const { totalDocs } = await req.payload.count({
    collection: "seat-reservations",
    where: { session: { equals: id } },
    overrideAccess: true,
    req,
  });
  if (totalDocs > 0) {
    throw new APIError(
      "Cette session a des réservations : elle ne peut pas être supprimée. Choisissez plutôt « Annulée ».",
      400,
      undefined,
      true,
    );
  }
};

/** A dated session of a training, open to everybody (Task 6.2; AC-05). Fields are PROVISIONAL (docs/sessions.md). */
export const PublicSessions: CollectionConfig = {
  slug: "public-sessions",
  labels: { singular: "Session", plural: "Sessions" },
  disableDuplicate: true,
  admin: {
    group: "Catalogue",
    hidden: hiddenFromNonStaff,
    useAsTitle: "startsAt",
    defaultColumns: ["startsAt", "training", "capacity", "status"],
    description:
      "Sessions inter-entreprises des formations. Le site montre les sessions ouvertes à venir, sur la page de leur formation.",
  },
  defaultSort: "startsAt",
  access: {
    read: visibleSessionsOrCatalogStaff,
    create: catalogStaff("editor"),
    update: catalogStaff("editor"),
    delete: catalogStaff("manager"),
  },
  hooks: {
    beforeValidate: [refuseOtherSites],
    beforeChange: [protectReservations],
    afterChange: [updateReservations],
    beforeDelete: [keepReservations],
  },
  fields: [
    {
      name: "status",
      label: "État",
      type: "select",
      required: true,
      defaultValue: "draft",
      index: true,
      options: SESSION_STATUSES.map((value) => ({ value, label: SESSION_STATUS_LABELS[value] })),
      admin: {
        position: "sidebar",
        description:
          "« Annulée » annule aussi toutes les réservations et prévient les participants par e-mail. C’est définitif.",
      },
    },
    {
      name: "training",
      label: "Formation",
      type: "relationship",
      relationTo: "trainings",
      required: true,
      index: true,
      // People reserved a seat for this training: it never becomes another one.
      access: { update: () => false },
      admin: { description: "Ne peut plus être changée une fois la session enregistrée." },
    },
    parisDate("startsAt", "Début (heure de Paris)"),
    {
      ...parisDate("endsAt", "Fin (heure de Paris)"),
      validate: (value: unknown, { data }: { data: unknown }) => {
        if (value === null || value === undefined || value === "") {
          return "Ce champ est obligatoire.";
        }
        const startsAt = (data as Partial<PublicSession>).startsAt;
        return startsAt === undefined || new Date(value as string) > new Date(startsAt)
          ? true
          : "La fin doit être après le début.";
      },
    },
    {
      name: "location",
      label: "Lieu",
      type: "text",
      required: true,
      maxLength: 200,
      admin: {
        description:
          "Visible sur le site, par exemple « Paris 12e » ou « À distance ». N’y mettez pas de lien de visioconférence.",
      },
    },
    {
      name: "capacity",
      label: "Nombre de places",
      type: "number",
      required: true,
      min: 1,
      max: MAX_CAPACITY,
      admin: {
        step: 1,
        description:
          "Si vous ajoutez des places, elles sont proposées d’abord à la liste d’attente.",
      },
      validate: (value: unknown) =>
        typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_CAPACITY
          ? true
          : `Un nombre entier de 1 à ${MAX_CAPACITY}.`,
    },
  ],
};

import type { CollectionConfig, FieldHook } from "payload";

import type { SeatReservation } from "../../../payload-types";
import { hiddenFromNonStaff, nobody } from "../../core";
import { ownReservationsOrCatalogManager } from "../access";
import { RESERVATION_STATUS_LABELS, RESERVATION_STATUSES } from "../sessions/definitions";

/**
 * How the academy's managers know who comes: they may not open accounts. Read from the account, as the system, and only
 * for a request that was allowed to read this reservation; the services and jobs do not need it.
 */
const readParticipantEmail: FieldHook<SeatReservation> = async ({
  overrideAccess,
  req,
  siblingData,
}) => {
  const { participant } = siblingData as Partial<SeatReservation>;
  const id = typeof participant === "object" ? participant?.id : participant;
  if (overrideAccess !== false || req.user === null || id === undefined) {
    return undefined;
  }
  if (id === req.user.id) {
    return req.user.email;
  }
  const account = await req.payload.findByID({
    collection: "users",
    id,
    select: { email: true },
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
    req,
  });
  return account?.email;
};

/**
 * Seats and waitlist places (Task 6.2; AC-05, AC-06). Personal data, kept to the minimum: which account, which session,
 * which state. Nobody writes here through the API: only `services/seats.ts` does, with the session locked. A person
 * reads their own reservations; the academy's managers read them all; the association reads none.
 */
export const SeatReservations: CollectionConfig = {
  slug: "seat-reservations",
  labels: { singular: "Réservation", plural: "Réservations" },
  disableDuplicate: true,
  admin: {
    group: "Catalogue",
    hidden: hiddenFromNonStaff,
    defaultColumns: ["participantEmail", "companyOrder", "session", "status", "expiresAt"],
    description:
      "Places réservées et listes d’attente, en lecture seule : le site les gère automatiquement.",
  },
  defaultSort: "-createdAt",
  access: {
    read: ownReservationsOrCatalogManager,
    create: nobody,
    update: nobody,
    delete: nobody,
  },
  fields: [
    {
      name: "status",
      label: "État",
      type: "select",
      required: true,
      index: true,
      options: RESERVATION_STATUSES.map((value) => ({
        value,
        label: RESERVATION_STATUS_LABELS[value],
      })),
    },
    {
      name: "session",
      label: "Session",
      type: "relationship",
      relationTo: "public-sessions",
      required: true,
      index: true,
      admin: {
        components: { Field: "/modules/catalog/components/SessionField#SessionField" },
      },
    },
    {
      // Not required in the database: deleting an account empties it and leaves an anonymous reservation.
      name: "participant",
      label: "Compte",
      type: "relationship",
      relationTo: "users",
      index: true,
      admin: { hidden: true },
    },
    {
      // Computed for whoever may read the reservation, never stored.
      name: "participantEmail",
      label: "Participant",
      type: "text",
      virtual: true,
      admin: { readOnly: true },
      hooks: { afterRead: [readParticipantEmail] },
    },
    {
      // A seat ordered by a company (Task 7.1): one reservation per seat, without an account. Names are on the order.
      name: "companyOrder",
      label: "Commande d’entreprise",
      type: "relationship",
      relationTo: "company-orders",
      index: true,
    },
    {
      name: "expiresAt",
      label: "Payer avant le",
      type: "date",
      index: true,
      admin: { date: { pickerAppearance: "dayAndTime" } },
    },
  ],
};

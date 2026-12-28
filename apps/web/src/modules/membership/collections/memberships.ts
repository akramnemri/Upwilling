import type { CollectionConfig, FieldHook } from "payload";

import type { Membership } from "../../../payload-types";
import { hiddenFromNonStaff, nobody } from "../../core";
import { ownMembershipsOrManager } from "../access";
import { MEMBERSHIP_STATUS_LABELS, MEMBERSHIP_STATUSES } from "../definitions";
import { MEMBERSHIP_GROUP } from "./membership-plans";

/**
 * How the association's managers know who a member is: they may not open accounts. Read from the account, as the system,
 * and only for a request that was allowed to read this membership (same as the catalogue's reservations).
 */
const readMemberEmail: FieldHook<Membership> = async ({ overrideAccess, req, siblingData }) => {
  const { member } = siblingData as Partial<Membership>;
  const id = typeof member === "object" ? member?.id : member;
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
 * One membership per payment (Task 5.5; CB-02, CB-03). Nobody writes here through the API: only this module's services
 * do, holding the person's lock (services/member-lock.ts). The payer's name and email are on the order, frozen at the time.
 */
export const Memberships: CollectionConfig = {
  slug: "memberships",
  labels: { singular: "Adhésion", plural: "Adhésions" },
  disableDuplicate: true,
  defaultSort: "-createdAt",
  admin: {
    group: MEMBERSHIP_GROUP,
    hidden: hiddenFromNonStaff,
    useAsTitle: "orderReference",
    defaultColumns: ["memberEmail", "planName", "status", "endsAt", "toRefund"],
    description:
      "En lecture seule : une adhésion devient active quand Stripe confirme le paiement. Pour voir les paiements reçus en trop, filtrez sur « À rembourser ».",
  },
  access: {
    read: ownMembershipsOrManager,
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
      options: MEMBERSHIP_STATUSES.map((value) => ({
        value,
        label: MEMBERSHIP_STATUS_LABELS[value],
      })),
    },
    {
      name: "toRefund",
      label: "À rembourser",
      type: "checkbox",
      defaultValue: false,
      index: true,
      admin: {
        description:
          "Payée alors que la personne avait déjà une adhésion active, ou plus de compte : rien n’a été activé ni prolongé.",
      },
    },
    {
      // Not required in the database: deleting an account empties it and leaves an anonymous membership.
      name: "member",
      label: "Compte",
      type: "relationship",
      relationTo: "users",
      index: true,
      admin: { hidden: true },
    },
    {
      // Computed for whoever may read the membership, never stored.
      name: "memberEmail",
      label: "Membre",
      type: "text",
      virtual: true,
      admin: { readOnly: true },
      hooks: { afterRead: [readMemberEmail] },
    },
    { name: "planName", label: "Formule", type: "text", required: true },
    { name: "amountCents", label: "Montant (centimes)", type: "number", required: true },
    { name: "durationMonths", label: "Durée (mois)", type: "number", required: true },
    { name: "startsAt", label: "Début", type: "date" },
    // Midnight in Paris after the last day (membership-dates.ts).
    { name: "endsAt", label: "Fin (jour non compris)", type: "date", index: true },
    { name: "paidAt", label: "Payée le", type: "date" },
    {
      name: "plan",
      label: "Formule d’origine",
      type: "relationship",
      relationTo: "membership-plans",
      admin: { hidden: true },
    },
    {
      // The membership this one was meant to extend, chosen when the person started renewing. Empty: a first one.
      name: "renewalOf",
      label: "Renouvelle l’adhésion",
      type: "relationship",
      relationTo: "memberships",
      index: true,
    },
    {
      // Links to the order (« Ventes » → « Commandes »); made by the server, never taken from the browser.
      name: "orderReference",
      label: "Référence de la commande",
      type: "text",
      required: true,
      unique: true,
    },
  ],
};

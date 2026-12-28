import type { CollectionConfig } from "payload";

import { hiddenFromNonStaff, nobody } from "../../core";
import { membershipManager } from "../access";
import { DONATION_STATUS_LABELS, DONATION_STATUSES } from "../donations/rules";

/**
 * One donation per payment (Task 5.6, CB-04). Holds no personal data: the donor's name and email are on the order only,
 * where they are erased if nothing is ever paid (services/unpaid-donors.ts). Nobody writes here through the API.
 */
export const Donations: CollectionConfig = {
  slug: "donations",
  labels: { singular: "Don", plural: "Dons" },
  disableDuplicate: true,
  defaultSort: "-createdAt",
  admin: {
    group: "Dons",
    hidden: hiddenFromNonStaff,
    useAsTitle: "orderReference",
    defaultColumns: ["createdAt", "amountCents", "status", "paidAt"],
    description:
      "En lecture seule : un don est « Reçu » quand Stripe confirme le paiement. Le nom et l’e-mail du donateur sont dans « Ventes » → « Commandes », sous la même référence. Un don remboursé dans Stripe reste « Reçu » ici.",
  },
  access: {
    read: membershipManager,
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
      options: DONATION_STATUSES.map((value) => ({ value, label: DONATION_STATUS_LABELS[value] })),
    },
    { name: "amountCents", label: "Montant (centimes)", type: "number", required: true },
    { name: "paidAt", label: "Payé le", type: "date" },
    {
      // Made by the server, never taken from the browser.
      name: "orderReference",
      label: "Référence de la commande",
      type: "text",
      required: true,
      unique: true,
    },
  ],
};

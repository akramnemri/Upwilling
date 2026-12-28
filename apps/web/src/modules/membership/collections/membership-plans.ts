import type { CollectionConfig, NumberFieldSingleValidation } from "payload";

import { hiddenFromNonStaff, nobody } from "../../core";
import { activePlansOrMembershipManager, membershipManager, refuseOtherSites } from "../access";

export const MEMBERSHIP_GROUP = "Adhésions";

/** From 1 € (Stripe takes no payment under 0,50 €) to 10 000 €, low enough to catch extra zeros. */
const validateAmount: NumberFieldSingleValidation = (value) =>
  (typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 1_000_000) ||
  "Nombre entier de centimes, entre 100 et 1 000 000 (par exemple 3000 pour 30 €).";

/**
 * What one can subscribe to (Task 5.5; CB-02). No migration creates any: until the association enters its own
 * categories and amounts, nothing is on sale. A membership keeps its own copy of the name, amount and length, so
 * changing a plan never changes what somebody already bought.
 */
export const MembershipPlans: CollectionConfig = {
  slug: "membership-plans",
  labels: { singular: "Formule d’adhésion", plural: "Formules d’adhésion" },
  disableDuplicate: true,
  defaultSort: "position",
  admin: {
    group: MEMBERSHIP_GROUP,
    hidden: hiddenFromNonStaff,
    useAsTitle: "name",
    defaultColumns: ["name", "amountCents", "durationMonths", "active"],
    description:
      "Catégories et montants proposés sur la page « Adhérer ». Une modification ne change rien aux adhésions déjà prises.",
  },
  access: {
    read: activePlansOrMembershipManager,
    create: membershipManager,
    update: membershipManager,
    // Withdrawn by unticking « Proposée sur le site »: past memberships still point to it.
    delete: nobody,
  },
  hooks: { beforeValidate: [refuseOtherSites] },
  fields: [
    { name: "name", label: "Nom", type: "text", required: true, maxLength: 80 },
    { name: "description", label: "Pour qui", type: "textarea", maxLength: 300 },
    {
      name: "amountCents",
      label: "Montant (centimes)",
      type: "number",
      required: true,
      validate: validateAmount,
      admin: { description: "En centimes : 3000 pour 30 €." },
    },
    {
      name: "durationMonths",
      label: "Durée (mois)",
      type: "number",
      required: true,
      min: 1,
      max: 36,
      defaultValue: 12,
      admin: { step: 1, description: "À partir du jour du paiement." },
    },
    {
      name: "active",
      label: "Proposée sur le site",
      type: "checkbox",
      defaultValue: false,
      index: true,
    },
    {
      name: "position",
      label: "Ordre d’affichage",
      type: "number",
      required: true,
      defaultValue: 0,
    },
  ],
};

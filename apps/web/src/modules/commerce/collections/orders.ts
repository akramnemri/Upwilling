import type { CollectionConfig, NumberFieldSingleValidation } from "payload";

import { ORDER_STATUSES } from "../services/order-status";
import { COMMERCE_GROUP, commerceAccess } from "./access";

/** Money is integer cents everywhere (02_CODING_STANDARDS.md §6). */
export const wholeCents: NumberFieldSingleValidation = (value) =>
  (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) ||
  "Montant invalide : nombre entier de centimes attendu.";

/**
 * One order of one site, paid online or, for companies, by transfer (Task 7.3). What it sells (a membership, a donation, a
 * training) is added by the task that sells it; the payment core only knows lines and a total.
 */
export const Orders: CollectionConfig = {
  slug: "orders",
  labels: { singular: "Commande", plural: "Commandes" },
  access: commerceAccess,
  disableDuplicate: true,
  defaultSort: "-createdAt",
  admin: {
    group: COMMERCE_GROUP,
    useAsTitle: "reference",
    defaultColumns: ["reference", "status", "totalCents", "createdAt"],
    description:
      "L’état d’une commande change seulement quand Stripe confirme le paiement, ou quand un responsable enregistre un virement (« Catalogue » → « Commandes d’entreprises »).",
  },
  fields: [
    // Chosen by the server for one submission of the order form: a double click creates one order.
    { name: "reference", label: "Référence", type: "text", required: true, unique: true },
    {
      name: "status",
      label: "État",
      type: "select",
      required: true,
      index: true,
      options: [...ORDER_STATUSES],
    },
    {
      name: "items",
      label: "Lignes",
      type: "array",
      required: true,
      minRows: 1,
      fields: [
        { name: "label", label: "Intitulé", type: "text", required: true },
        { name: "quantity", label: "Quantité", type: "number", required: true, min: 1 },
        {
          name: "unitPriceCents",
          label: "Prix unitaire (centimes)",
          type: "number",
          required: true,
          validate: wholeCents,
        },
      ],
    },
    {
      name: "totalCents",
      label: "Total (centimes)",
      type: "number",
      required: true,
      validate: wholeCents,
    },
    { name: "currency", label: "Devise", type: "text", required: true, defaultValue: "eur" },
    // Not `required`: erasing a person's data empties them (services/data-requests.ts).
    { name: "customerName", label: "Client", type: "text" },
    { name: "customerEmail", label: "E-mail du client", type: "email", index: true },
    { name: "stripeSessionId", label: "Session Stripe", type: "text" },
    { name: "paidAt", label: "Payée le", type: "date" },
  ],
};

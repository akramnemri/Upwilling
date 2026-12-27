import type { CollectionConfig, NumberFieldSingleValidation } from "payload";

import { ORDER_STATUSES, PAYMENT_METHODS } from "../services/order-status";
import { COMMERCE_GROUP, commerceAccess } from "./access";

/** Money is integer cents everywhere (02_CODING_STANDARDS.md §6). */
export const wholeCents: NumberFieldSingleValidation = (value) =>
  (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) ||
  "Montant invalide : nombre entier de centimes attendu.";

/** One order for one training session, with one or several participants. */
export const Orders: CollectionConfig = {
  slug: "orders",
  labels: { singular: "Commande", plural: "Commandes" },
  access: commerceAccess,
  admin: { group: COMMERCE_GROUP, useAsTitle: "reference" },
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
      name: "method",
      label: "Mode de paiement",
      type: "select",
      required: true,
      options: [...PAYMENT_METHODS],
    },
    { name: "sessionRef", label: "Session", type: "text", required: true },
    { name: "sessionLabel", label: "Intitulé", type: "text", required: true },
    {
      name: "unitPriceCents",
      label: "Prix par participant (centimes)",
      type: "number",
      required: true,
      validate: wholeCents,
    },
    {
      name: "totalCents",
      label: "Total (centimes)",
      type: "number",
      required: true,
      validate: wholeCents,
    },
    { name: "currency", label: "Devise", type: "text", required: true, defaultValue: "eur" },
    { name: "customerName", label: "Client", type: "text", required: true },
    { name: "customerEmail", label: "E-mail du client", type: "email", required: true },
    { name: "customerAddress", label: "Adresse du client", type: "textarea", required: true },
    { name: "customerSiren", label: "SIREN du client", type: "text" },
    { name: "customerVatNumber", label: "N° de TVA du client", type: "text" },
    { name: "purchaseOrderNumber", label: "N° de bon de commande", type: "text" },
    { name: "paymentTermsDays", label: "Délai de paiement (jours)", type: "number" },
    {
      name: "participants",
      label: "Participants",
      type: "array",
      required: true,
      minRows: 1,
      fields: [
        { name: "name", label: "Nom", type: "text", required: true },
        { name: "email", label: "E-mail", type: "email", required: true },
      ],
    },
    { name: "stripeSessionId", label: "Session Stripe", type: "text", unique: true },
    { name: "transferReference", label: "Référence du virement", type: "text" },
    { name: "paidAt", label: "Payée le", type: "date" },
  ],
};

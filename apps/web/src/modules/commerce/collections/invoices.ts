import type { CollectionConfig } from "payload";

import { COMMERCE_GROUP, commerceAccess } from "./access";
import { wholeCents } from "./orders";

/**
 * An issued invoice. Never edited or deleted. `document` is a frozen copy of everything printed on it (seller, buyer,
 * lines, terms), so a later change of address or price never alters an invoice already sent.
 */
export const Invoices: CollectionConfig = {
  slug: "invoices",
  labels: { singular: "Facture", plural: "Factures" },
  access: commerceAccess,
  admin: { group: COMMERCE_GROUP, useAsTitle: "number" },
  // One numbering sequence per legal entity: the same number may exist once on each site.
  indexes: [{ fields: ["tenant", "number"], unique: true }],
  fields: [
    { name: "number", label: "Numéro", type: "text", required: true },
    // One invoice per order: asking twice returns the first one.
    {
      name: "order",
      label: "Commande",
      type: "relationship",
      relationTo: "orders",
      required: true,
      unique: true,
    },
    { name: "issuedOn", label: "Émise le", type: "text", required: true },
    { name: "dueOn", label: "Échéance", type: "text", required: true },
    {
      name: "totalCents",
      label: "Total TTC (centimes)",
      type: "number",
      required: true,
      validate: wholeCents,
    },
    { name: "document", label: "Contenu", type: "json", required: true },
  ],
};

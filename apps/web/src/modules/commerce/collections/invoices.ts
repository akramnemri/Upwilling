import type { CollectionConfig } from "payload";

import { hiddenFromNonStaff, nobody } from "../../core";
import { INVOICE_KIND_LABELS, INVOICE_KINDS } from "../invoices/invoice-content";
import { serveInvoice } from "../services/invoices";
import { COMMERCE_GROUP, ownInvoicesOrManager } from "./access";
import { wholeCents } from "./orders";

const day = { pickerAppearance: "dayOnly", displayFormat: "dd/MM/yyyy" } as const;

/**
 * Issued invoices and credit notes (Task 7.4, ADR-037), written by the worker (services/invoices.ts). A trigger of the database
 * refuses any change or deletion, by anybody: only `emailedAt` and `paidOn` may be filled in, once, and `account` emptied.
 */
export const Invoices: CollectionConfig = {
  slug: "invoices",
  labels: { singular: "Facture ou avoir", plural: "Factures et avoirs" },
  disableDuplicate: true,
  defaultSort: "-id",
  // The site's list, and one series of numbers per legal entity.
  indexes: [
    { fields: ["tenant", "number"], unique: true },
    { fields: ["order", "kind"], unique: true },
  ],
  admin: {
    group: COMMERCE_GROUP,
    hidden: hiddenFromNonStaff,
    useAsTitle: "number",
    defaultColumns: ["number", "kind", "customerName", "totalCents", "issuedOn", "emailedAt"],
    description:
      "Émis automatiquement, jamais modifiés ni supprimés : un avoir annule une facture. Les documents « SPÉCIMEN » n’ont aucune valeur. L’icône « Aperçu » (une flèche qui sort d’un carré, au-dessus des champs) ouvre le PDF.",
    preview: ({ id }) => `/api/invoices/${String(id)}/pdf`,
  },
  access: {
    read: ownInvoicesOrManager,
    create: nobody,
    update: nobody,
    delete: nobody,
  },
  endpoints: [
    {
      // For the managers. Buyers download from their order's page: the sites refuse Payload's addresses.
      path: "/:id/pdf",
      method: "get",
      handler: ({ payload, routeParams, user }) =>
        serveInvoice(payload, String(routeParams?.id), user),
    },
  ],
  fields: [
    { name: "number", label: "Numéro", type: "text", required: true },
    {
      name: "kind",
      label: "Type",
      type: "select",
      required: true,
      options: INVOICE_KINDS.map((value) => ({ value, label: INVOICE_KIND_LABELS[value] })),
    },
    { name: "customerName", label: "Client", type: "text", required: true },
    {
      name: "totalCents",
      label: "Total TTC (centimes)",
      type: "number",
      required: true,
      validate: wholeCents,
    },
    { name: "issuedOn", label: "Émis le", type: "date", required: true, admin: { date: day } },
    {
      // Task 7.3: an invoice issued before its payment.
      name: "dueOn",
      label: "À payer au plus tard le",
      type: "date",
      admin: { date: day, condition: (data) => Boolean(data.dueOn) },
    },
    { name: "paidOn", label: "Payée le", type: "date", admin: { date: day } },
    {
      name: "emailedAt",
      label: "Envoyé par e-mail le",
      type: "date",
      admin: { description: "Vide : l’e-mail n’est pas encore parti." },
    },
    {
      name: "corrects",
      label: "Annule la facture",
      type: "relationship",
      relationTo: "invoices",
      admin: { condition: (data) => data.kind === "credit_note" },
    },
    {
      name: "order",
      label: "Commande",
      type: "relationship",
      relationTo: "orders",
      required: true,
    },
    {
      name: "orderReference",
      label: "Référence de la commande",
      type: "text",
      required: true,
      index: true,
    },
    { name: "specimen", label: "Spécimen, sans valeur", type: "checkbox", required: true },
    {
      // Who may download it. Emptied when the account is deleted: the document stays, for the managers.
      name: "account",
      type: "relationship",
      relationTo: "users",
      index: true,
      admin: { hidden: true },
    },
    // Place in our own series: the next number is found from it. Empty when a real tool gives the numbers.
    { name: "sequence", type: "number", index: true, admin: { hidden: true } },
    // Everything the PDF was drawn from (invoices/invoice-content.ts).
    { name: "content", type: "json", required: true, admin: { hidden: true } },
    // The file, base64. Never in an answer of the API: serveInvoice alone reads it.
    { name: "pdf", type: "textarea", required: true, hidden: true },
  ],
};

import type { CollectionConfig } from "payload";

import { hiddenFromNonStaff, nobody } from "../../core";
import { ownReceiptsOrManager } from "../access";
import { RECEIPT_KIND_LABELS, RECEIPT_KINDS } from "../receipts/receipt-content";
import { serveReceipt } from "../services/receipt-file";
import { MEMBERSHIP_GROUP } from "./membership-plans";

/**
 * One receipt per paid order of the association (Task 5.5 PR B, ADR-030): memberships and
 * donations, in the same numbers. Written once by the worker (services/receipts.ts), then only `emailedAt` changes. Nobody creates, changes or deletes one: the numbers must stay without gaps.
 */
export const Receipts: CollectionConfig = {
  slug: "receipts",
  labels: { singular: "Reçu", plural: "Reçus" },
  disableDuplicate: true,
  defaultSort: "-id",
  admin: {
    group: MEMBERSHIP_GROUP,
    hidden: hiddenFromNonStaff,
    useAsTitle: "number",
    defaultColumns: ["number", "kind", "payerName", "issuedAt", "emailedAt"],
    description:
      "Reçus de paiement, émis automatiquement et jamais modifiés. Ce ne sont pas des reçus fiscaux. Dans un reçu, l’icône « Aperçu » (une flèche qui sort d’un carré, au-dessus des champs) ouvre le PDF.",
    preview: ({ id }) => `/api/receipts/${String(id)}/pdf`,
  },
  access: {
    read: ownReceiptsOrManager,
    create: nobody,
    update: nobody,
    delete: nobody,
  },
  endpoints: [
    {
      // For the managers. Members download from their account: the sites refuse Payload's addresses.
      path: "/:id/pdf",
      method: "get",
      handler: ({ payload, routeParams, user }) =>
        serveReceipt(payload, String(routeParams?.id), user),
    },
  ],
  fields: [
    { name: "number", label: "Numéro", type: "text", required: true, unique: true },
    { name: "payerName", label: "Reçu de", type: "text", required: true },
    { name: "issuedAt", label: "Émis le", type: "date", required: true },
    {
      name: "emailedAt",
      label: "Envoyé par e-mail le",
      type: "date",
      index: true,
      admin: {
        description: "Vide : l’e-mail n’est pas encore parti, ou la commande n’a pas d’adresse.",
      },
    },
    {
      name: "kind",
      label: "Pour",
      type: "select",
      required: true,
      options: RECEIPT_KINDS.map((value) => ({ value, label: RECEIPT_KIND_LABELS[value] })),
    },
    {
      name: "order",
      label: "Commande",
      type: "relationship",
      relationTo: "orders",
      required: true,
      unique: true,
    },
    {
      // Who may download it. Emptied when the account is deleted: the receipt stays, for the managers.
      name: "account",
      type: "relationship",
      relationTo: "users",
      index: true,
      admin: { hidden: true },
    },
    // The number's two parts: the next one is found from them.
    { name: "year", type: "number", required: true, index: true, admin: { hidden: true } },
    { name: "sequence", type: "number", required: true, admin: { hidden: true } },
    // The text printed in the PDF (receipts/receipt-content.ts).
    { name: "content", type: "json", required: true, admin: { hidden: true } },
    // The file, base64. Never in an answer of the API: serveReceipt alone reads it.
    { name: "pdf", type: "textarea", required: true, hidden: true },
  ],
};

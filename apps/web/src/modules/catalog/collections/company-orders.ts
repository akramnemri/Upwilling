import type { CollectionConfig } from "payload";

import { hiddenFromNonStaff, nobody } from "../../core";
import { ownCompanyOrdersOrCatalogManager } from "../access";
import { REDUCTION_KINDS } from "../company-orders/amounts";
import {
  COMPANY_ORDER_STATUS_LABELS,
  COMPANY_ORDER_STATUSES,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
} from "../company-orders/definitions";

const REDUCTION_KIND_LABELS: Readonly<Record<(typeof REDUCTION_KINDS)[number], string>> = {
  code: "Code promo",
  member: "Tarif membre",
  group: "Tarif groupe",
};

const day = { pickerAppearance: "dayOnly", displayFormat: "dd/MM/yyyy" } as const;
const byTransfer = (data: Partial<Record<string, unknown>>) => data.paymentMethod === "transfer";

/**
 * Seats a company ordered in a public session (Task 7.1; AC-03). Personal data: a contact and participants. Nobody writes here
 * through the API: only this module's services do, with the session locked. The buyer reads their own orders; the academy's
 * managers read them all. The amount paid and the buyer's email are on the order of the same reference (commerce).
 */
export const CompanyOrders: CollectionConfig = {
  slug: "company-orders",
  labels: { singular: "Commande d’entreprise", plural: "Commandes d’entreprises" },
  disableDuplicate: true,
  defaultSort: "-createdAt",
  admin: {
    group: "Catalogue",
    hidden: hiddenFromNonStaff,
    useAsTitle: "companyName",
    defaultColumns: ["companyName", "trainingTitle", "seats", "totalCents", "status", "createdAt"],
    description:
      "En lecture seule. Par carte, les places sont confirmées quand Stripe confirme le paiement ; par virement, quand un responsable enregistre l’argent reçu, depuis la commande. Filtrez sur « À rembourser » pour voir les paiements à rendre, à faire dans Stripe ou par virement. Les factures et les avoirs sont dans « Ventes » → « Factures et avoirs ». L’e-mail de l’acheteur est dans « Ventes » → « Commandes », sous la même référence.",
  },
  access: {
    read: ownCompanyOrdersOrCatalogManager,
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
      options: COMPANY_ORDER_STATUSES.map((value) => ({
        value,
        label: COMPANY_ORDER_STATUS_LABELS[value],
      })),
    },
    {
      name: "transferPanel",
      type: "ui",
      admin: {
        condition: byTransfer,
        components: { Field: "/modules/catalog/components/TransferPanel#TransferPanel" },
      },
    },
    {
      name: "paymentMethod",
      label: "Moyen de paiement",
      type: "select",
      required: true,
      defaultValue: "card",
      options: PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] })),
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
    // As they were when ordered: the training may change afterwards.
    { name: "trainingTitle", label: "Formation", type: "text", required: true },
    { name: "seats", label: "Nombre de places", type: "number", required: true },
    {
      name: "unitPriceCents",
      label: "Prix payé par personne (centimes)",
      type: "number",
      required: true,
    },
    // The reduction as it was when ordered (Task 7.2): the code or the rate may change afterwards. All empty without one.
    {
      name: "reductionKind",
      label: "Réduction",
      type: "select",
      options: REDUCTION_KINDS.map((value) => ({ value, label: REDUCTION_KIND_LABELS[value] })),
    },
    { name: "reductionLabel", label: "Intitulé de la réduction", type: "text" },
    {
      name: "reductionUnitCents",
      label: "Réduction par personne (centimes), déjà déduite du prix payé",
      type: "number",
    },
    { name: "reductionCode", label: "Code utilisé", type: "text" },
    {
      // Counts the uses of the code (services/company-pricing.ts).
      name: "promoCode",
      label: "Code promo",
      type: "relationship",
      relationTo: "promo-codes",
      index: true,
      admin: { hidden: true },
    },
    { name: "totalCents", label: "Total (centimes)", type: "number", required: true },
    { name: "vatNote", label: "Mention de TVA", type: "text", required: true },
    { name: "paidAt", label: "Payée le", type: "date" },
    // Transfers only (Task 7.3): calendar days, noon in UTC like the other dates of the admin.
    {
      name: "purchaseOrderNumber",
      label: "Bon de commande du client",
      type: "text",
      admin: { condition: byTransfer },
    },
    {
      name: "dueOn",
      label: "À payer au plus tard le",
      type: "date",
      admin: { date: day, condition: byTransfer },
    },
    {
      name: "heldUntil",
      label: "Places gardées jusqu’au",
      type: "date",
      admin: { date: day, condition: byTransfer },
    },
    {
      name: "dueSoonReminderAt",
      label: "Rappel avant l’échéance, le",
      type: "date",
      admin: { condition: byTransfer },
    },
    {
      name: "lateReminderAt",
      label: "Rappel après l’échéance, le",
      type: "date",
      admin: { condition: byTransfer },
    },
    {
      // Money: who said it arrived. Empty once their account is deleted.
      name: "paymentRecordedBy",
      label: "Virement enregistré par",
      type: "relationship",
      relationTo: "users",
      admin: { condition: (data) => Boolean(data.paymentRecordedBy) },
    },
    {
      // When they said so, which may be weeks after `paidAt`: the analytics database counts the order in that month (ADR-044).
      name: "paymentRecordedAt",
      label: "Virement enregistré le",
      type: "date",
      admin: { condition: (data) => Boolean(data.paymentRecordedAt) },
    },
    // Not `required`, down to the participants: erased when nobody paid (services/company-order-data.ts).
    { name: "companyName", label: "Entreprise", type: "text" },
    { name: "siren", label: "SIREN", type: "text" },
    { name: "billingAddress", label: "Adresse de facturation", type: "textarea" },
    { name: "contactName", label: "Contact", type: "text" },
    {
      name: "participants",
      label: "Participants",
      type: "array",
      fields: [
        { name: "name", label: "Nom", type: "text", required: true },
        { name: "email", label: "E-mail", type: "email", required: true },
      ],
    },
    {
      // Not required in the database: deleting an account empties it and leaves the order.
      name: "buyer",
      label: "Compte",
      type: "relationship",
      relationTo: "users",
      index: true,
      admin: { hidden: true },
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

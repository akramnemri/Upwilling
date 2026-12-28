import type { CollectionConfig } from "payload";

import { COMMERCE_GROUP, commerceAccess } from "./access";

/**
 * Stripe events received and accepted. The unique `eventId` is what makes a repeated delivery harmless. Only the
 * facts needed to process the event are kept: Stripe's full payload holds the customer's name, email and address.
 */
export const StripeEvents: CollectionConfig = {
  slug: "stripe-events",
  labels: { singular: "Événement Stripe", plural: "Événements Stripe" },
  access: commerceAccess,
  admin: {
    group: COMMERCE_GROUP,
    useAsTitle: "eventId",
    defaultColumns: ["eventId", "type", "outcome", "createdAt"],
  },
  fields: [
    { name: "eventId", type: "text", required: true, unique: true },
    { name: "type", type: "text", required: true },
    { name: "sessionId", type: "text", required: true },
    { name: "orderReference", type: "text", required: true },
    { name: "paymentStatus", type: "text", required: true },
    { name: "amountCents", type: "number", required: true },
    { name: "currency", type: "text", required: true },
    { name: "outcome", label: "Résultat", type: "text" },
    { name: "processedAt", label: "Traité le", type: "date" },
  ],
};

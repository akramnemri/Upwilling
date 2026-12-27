import type { CollectionConfig } from "payload";

import { COMMERCE_GROUP, commerceAccess } from "./access";

/** SPIKE ONLY: stands in for the LMS enrollment. One per order and participant, guaranteed by the database. */
export const SpikeEnrollments: CollectionConfig = {
  slug: "spike-enrollments",
  labels: { singular: "Inscription (essai)", plural: "Inscriptions (essai)" },
  access: commerceAccess,
  admin: { group: COMMERCE_GROUP },
  indexes: [{ fields: ["order", "participantEmail"], unique: true }],
  fields: [
    { name: "order", type: "relationship", relationTo: "orders", required: true },
    { name: "sessionRef", type: "text", required: true },
    { name: "participantEmail", type: "email", required: true },
  ],
};

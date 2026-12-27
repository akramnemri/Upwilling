import type { CollectionConfig } from "payload";

import { inAcademy, ownOrPublisher, publishersOnly } from "../access";

/** Who may follow a course, until when. Created by hand here; by `order.paid` in the real LMS (Task 8.2). */
export const Enrollments: CollectionConfig = {
  slug: "enrollments",
  labels: { singular: "Inscription", plural: "Inscriptions" },
  admin: {
    group: "Formation en ligne",
    defaultColumns: ["user", "course", "status", "expiresAt"],
    description: "Donne à un compte l'accès à un cours publié.",
  },
  access: {
    read: ownOrPublisher,
    create: publishersOnly,
    update: publishersOnly,
    delete: publishersOnly,
  },
  hooks: { beforeValidate: [inAcademy] },
  indexes: [{ fields: ["user", "course"], unique: true }],
  fields: [
    {
      name: "user",
      label: "Compte",
      type: "relationship",
      relationTo: "users",
      required: true,
      index: true,
    },
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      required: true,
      index: true,
    },
    {
      name: "status",
      label: "État",
      type: "select",
      required: true,
      defaultValue: "active",
      options: [
        { value: "active", label: "Active" },
        { value: "revoked", label: "Retirée" },
      ],
    },
    { name: "expiresAt", label: "Fin d'accès (facultatif)", type: "date" },
  ],
};

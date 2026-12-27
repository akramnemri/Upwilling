import type { CollectionConfig } from "payload";

import { nobody } from "../../core";
import { inAcademy, ownOrPublisher } from "../access";

/** One row per lesson an account has finished; written by `completeLesson` only. */
export const Progress: CollectionConfig = {
  slug: "progress",
  labels: { singular: "Progression", plural: "Progressions" },
  admin: {
    group: "Formation en ligne",
    defaultColumns: ["user", "lesson", "completedAt"],
    description: "Leçons terminées (lecture seule).",
  },
  access: { read: ownOrPublisher, create: nobody, update: nobody, delete: nobody },
  hooks: { beforeValidate: [inAcademy] },
  indexes: [{ fields: ["user", "lesson"], unique: true }],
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
      name: "lesson",
      label: "Leçon",
      type: "relationship",
      relationTo: "lessons",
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
    { name: "completedAt", label: "Terminée le", type: "date", required: true },
  ],
};

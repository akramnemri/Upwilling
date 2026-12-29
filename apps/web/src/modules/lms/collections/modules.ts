import type { CollectionConfig } from "payload";

import {
  deleteCoursePart,
  managersAndTrainers,
  readCoursePart,
  readCoursePartVersions,
  updateCoursePart,
} from "../access";
import { partsSaveDrafts } from "../draft-saves";
import { academyOnly, inWritableCourse, lastByDefault, refuseIfUsed } from "../hooks";
import { trainerChangesPart, trainerDeletesPart } from "../review/hooks";
import { ADMIN_GROUP, BY_POSITION, positionField, titleField } from "./fields";

/** A part of a course (Task 8.1). Always saved as a draft, published with its course. */
export const Modules: CollectionConfig = {
  slug: "modules",
  labels: { singular: "Module", plural: "Modules" },
  // A copy would have no lesson.
  disableDuplicate: true,
  admin: {
    group: ADMIN_GROUP,
    useAsTitle: "title",
    defaultColumns: ["title", "course", "position", "_status"],
    description: "Une partie d’un cours. Un module est publié avec son cours.",
  },
  defaultSort: BY_POSITION,
  versions: { drafts: true, maxPerDoc: 50 },
  access: {
    read: readCoursePart,
    create: managersAndTrainers,
    update: updateCoursePart,
    delete: deleteCoursePart,
    readVersions: readCoursePartVersions,
  },
  hooks: {
    beforeOperation: [partsSaveDrafts],
    beforeValidate: [
      academyOnly,
      inWritableCourse,
      trainerChangesPart,
      lastByDefault("modules", "course"),
    ],
    beforeDelete: [
      trainerDeletesPart("modules"),
      refuseIfUsed(
        "lessons",
        "module",
        "Ce module contient encore des leçons, en ligne ou en préparation : supprimez-les ou déplacez-les d’abord. Un déplacement ne vaut en ligne qu’une fois le cours publié.",
      ),
    ],
  },
  fields: [
    titleField,
    {
      name: "lessons",
      label: "Leçons du module",
      type: "join",
      collection: "lessons",
      on: "module",
      defaultSort: "position",
      defaultLimit: 0,
      admin: { defaultColumns: ["position", "title", "_status"] },
    },
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      required: true,
      index: true,
      // The access rules rely on it: a module never changes course.
      access: { update: () => false },
      admin: { position: "sidebar", description: "Ne change plus une fois le module créé." },
    },
    positionField("le cours"),
  ],
};

import type { CollectionConfig } from "payload";

import {
  createCoursePart,
  deleteCoursePart,
  inAcademy,
  readCourseContent,
  readCourseVersions,
  updateCoursePart,
} from "../access";
import {
  checkDeletable,
  checkPartOfEditableCourse,
  partsSaveDrafts,
  refuseIfNotEmpty,
} from "../hooks";

export const Modules: CollectionConfig = {
  slug: "modules",
  labels: { singular: "Module", plural: "Modules" },
  admin: {
    group: "Formation en ligne",
    useAsTitle: "title",
    defaultColumns: ["title", "course", "position", "_status"],
    description: "Une partie d'un cours. Un module est publié avec son cours.",
  },
  defaultSort: "position",
  versions: { drafts: true },
  access: {
    read: readCourseContent("course"),
    create: createCoursePart,
    update: updateCoursePart,
    delete: deleteCoursePart,
    readVersions: readCourseVersions("version.course"),
  },
  hooks: {
    beforeOperation: [partsSaveDrafts],
    beforeValidate: [inAcademy],
    beforeChange: [checkPartOfEditableCourse],
    beforeDelete: [
      checkDeletable("modules"),
      refuseIfNotEmpty("lessons", "module", "Supprimez d'abord les leçons de ce module."),
    ],
  },
  fields: [
    { name: "title", label: "Titre", type: "text", required: true },
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      required: true,
      index: true,
    },
    {
      name: "position",
      label: "Ordre dans le cours",
      type: "number",
      required: true,
      defaultValue: 1,
      min: 1,
    },
    {
      name: "content",
      label: "Leçons du module",
      type: "join",
      collection: "lessons",
      on: "module",
      defaultSort: "position",
      admin: { defaultColumns: ["title", "position", "_status"] },
    },
  ],
};

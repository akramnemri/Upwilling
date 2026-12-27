import type { CollectionConfig } from "payload";

import {
  createCoursePart,
  deleteCoursePart,
  inAcademy,
  readCourseContent,
  readCourseVersions,
  updateCoursePart,
} from "../access";
import { lessonEditor } from "../blocks";
import {
  checkDeletable,
  checkPartOfEditableCourse,
  courseFromModule,
  partsSaveDrafts,
} from "../hooks";

export const Lessons: CollectionConfig = {
  slug: "lessons",
  labels: { singular: "Leçon", plural: "Leçons" },
  admin: {
    group: "Formation en ligne",
    useAsTitle: "title",
    defaultColumns: ["title", "module", "position", "_status"],
    description:
      "Une leçon est publiée avec son cours. Tapez « / » dans le contenu pour ajouter un bloc.",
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
    beforeValidate: [inAcademy, courseFromModule],
    beforeChange: [checkPartOfEditableCourse],
    beforeDelete: [checkDeletable("lessons")],
  },
  fields: [
    { name: "title", label: "Titre", type: "text", required: true },
    {
      name: "module",
      label: "Module",
      type: "relationship",
      relationTo: "modules",
      required: true,
      index: true,
    },
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      index: true,
      admin: { readOnly: true, position: "sidebar", description: "Rempli d'après le module." },
    },
    {
      name: "position",
      label: "Ordre dans le module",
      type: "number",
      required: true,
      defaultValue: 1,
      min: 1,
    },
    { name: "content", label: "Contenu", type: "richText", required: true, editor: lessonEditor() },
  ],
};

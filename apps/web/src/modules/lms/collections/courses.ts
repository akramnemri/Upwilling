import type { CollectionConfig } from "payload";

import {
  createCourse,
  inAcademy,
  publisherField,
  publishersOnly,
  readCourseContent,
  readCourseVersions,
  updateCourse,
} from "../access";
import {
  authorsSaveDrafts,
  checkReview,
  ownNewCourse,
  publishParts,
  refuseIfNotEmpty,
} from "../hooks";

export const Courses: CollectionConfig = {
  slug: "courses",
  labels: { singular: "Cours", plural: "Cours" },
  admin: {
    group: "Formation en ligne",
    useAsTitle: "title",
    defaultColumns: ["title", "trainer", "reviewStatus", "_status", "updatedAt"],
    description:
      "Un cours contient des modules, et chaque module des leçons. Publier un cours publie aussi ses modules et ses leçons.",
  },
  versions: { drafts: true },
  access: {
    read: readCourseContent("id"),
    create: createCourse,
    update: updateCourse,
    delete: publishersOnly,
    readVersions: readCourseVersions("parent"),
  },
  hooks: {
    beforeOperation: [authorsSaveDrafts],
    beforeValidate: [inAcademy, ownNewCourse],
    beforeChange: [checkReview],
    afterChange: [publishParts],
    beforeDelete: [
      refuseIfNotEmpty("modules", "course", "Supprimez d'abord les modules de ce cours."),
    ],
  },
  fields: [
    { name: "title", label: "Titre", type: "text", required: true },
    { name: "summary", label: "Résumé", type: "textarea" },
    {
      name: "parts",
      label: "Modules du cours",
      type: "join",
      collection: "modules",
      on: "course",
      defaultSort: "position",
      admin: { defaultColumns: ["title", "position", "_status"] },
    },
    {
      name: "trainer",
      label: "Formateur",
      type: "relationship",
      relationTo: "users",
      index: true,
      access: { create: publisherField, update: publisherField },
      admin: { position: "sidebar", description: "Le formateur qui peut modifier ce cours." },
    },
    {
      name: "reviewStatus",
      label: "Relecture",
      type: "select",
      required: true,
      defaultValue: "draft",
      options: [
        { value: "draft", label: "Brouillon" },
        { value: "submitted", label: "Soumis à relecture" },
        { value: "changesRequested", label: "Modifications demandées" },
        { value: "approved", label: "Validé" },
      ],
      admin: {
        position: "sidebar",
        description:
          "Formateur : choisissez « Soumis à relecture » puis enregistrez. Responsable : demandez des modifications ou validez, puis publiez.",
      },
    },
    {
      name: "reviewNote",
      label: "Commentaire de relecture",
      type: "textarea",
      access: { create: publisherField, update: publisherField },
      admin: { position: "sidebar", description: "Obligatoire pour demander des modifications." },
    },
  ],
};

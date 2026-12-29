import type { CollectionConfig } from "payload";

import { superAdminField } from "../../core";
import {
  managersAndTrainers,
  managersOnly,
  managersOnlyField,
  readCourse,
  readCourseVersions,
  updateCourse,
} from "../access";
import { trainersSaveDrafts } from "../draft-saves";
import { academyOnly, assignTrainerAtOnce, ownCourse, refuseIfUsed } from "../hooks";
import { publishParts } from "../publish-course";
import { ADMIN_GROUP, titleField } from "./fields";
import { courseMarkdownEndpoint, courseMarkdownField } from "./markdown-fields";

const FOLLOWED_MESSAGE =
  "Des personnes ont ou ont eu accès à ce cours : il ne peut pas être supprimé. Dépubliez-le plutôt.";
const NOT_EMPTY_MESSAGE =
  "Ce cours contient encore des modules ou des fichiers : supprimez-les d’abord, ou dépubliez le cours.";

/**
 * An online course of the academy (Task 8.1, AC-13): modules, which hold lessons. It is published as a whole
 * (publish-course.ts). Nothing here is public: see enrollments.ts for who follows it.
 */
export const Courses: CollectionConfig = {
  slug: "courses",
  labels: { singular: "Cours", plural: "Cours" },
  // A copy would have no module.
  disableDuplicate: true,
  admin: {
    group: ADMIN_GROUP,
    useAsTitle: "title",
    defaultColumns: ["title", "training", "trainer", "_status", "updatedAt"],
    components: {
      edit: { PublishButton: "/modules/lms/components/PublishCourseButton#PublishCourseButton" },
    },
    description:
      "Un cours contient des modules, et chaque module des leçons. Publier un cours publie aussi ses modules et ses leçons.",
  },
  versions: { drafts: true, maxPerDoc: 50 },
  access: {
    read: readCourse,
    create: managersAndTrainers,
    update: updateCourse,
    delete: managersOnly,
    readVersions: readCourseVersions,
  },
  endpoints: [courseMarkdownEndpoint],
  hooks: {
    beforeOperation: [trainersSaveDrafts],
    beforeValidate: [academyOnly, ownCourse],
    afterChange: [assignTrainerAtOnce, publishParts],
    beforeDelete: [
      refuseIfUsed("modules", "course", NOT_EMPTY_MESSAGE),
      refuseIfUsed("course-files", "course", NOT_EMPTY_MESSAGE),
      refuseIfUsed("enrollments", "course", FOLLOWED_MESSAGE),
    ],
  },
  fields: [
    titleField,
    {
      name: "summary",
      label: "Résumé",
      type: "textarea",
      localized: true,
      maxLength: 500,
      admin: { description: "Quelques phrases sur le contenu du cours." },
    },
    {
      name: "modules",
      label: "Modules du cours",
      type: "join",
      collection: "modules",
      on: "course",
      defaultSort: "position",
      defaultLimit: 0,
      admin: { defaultColumns: ["position", "title", "_status"] },
    },
    courseMarkdownField,
    {
      name: "training",
      label: "Formation du catalogue",
      type: "relationship",
      relationTo: "trainings",
      required: true,
      index: true,
      // What a course is sold as is decided by the academy, not by the trainer.
      access: { create: managersOnlyField, update: managersOnlyField },
      admin: {
        position: "sidebar",
        description: "La formation dont ce cours est le contenu en ligne. Choisie par l’académie.",
      },
    },
    {
      name: "trainer",
      label: "Formateur ou formatrice",
      type: "relationship",
      relationTo: "users",
      index: true,
      filterOptions: { roles: { contains: "trainer" } },
      // Payload would look the account up with the rights of whoever publishes: managers may not read accounts, so
      // they could not publish. Another kind of account gains nothing here: the access rules ask for the trainer role.
      validate: (): true => true,
      // Only a super admin reads the list of accounts (core `users`); a trainer's own courses are filled in for them.
      access: { create: superAdminField, update: superAdminField },
      admin: {
        position: "sidebar",
        allowCreate: false,
        description:
          "Le compte qui prépare ce cours. Attribué par un super administrateur, avec effet immédiat.",
      },
    },
  ],
};

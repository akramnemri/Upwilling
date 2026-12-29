import type { CollectionBeforeDeleteHook, CollectionConfig } from "payload";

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
import { publishParts, refuseIncompleteCourse } from "../publish-course";
import { readCourseGaps } from "../review/completeness";
import { REVIEW_STATES } from "../review/definitions";
import { rememberReviewRound, showReview, trainerChangesCourse } from "../review/hooks";
import { ADMIN_GROUP, partsList, titleField } from "./fields";
import { courseMarkdownEndpoint, courseMarkdownField } from "./markdown-fields";

const FOLLOWED_MESSAGE =
  "Des personnes ont ou ont eu accès à ce cours : il ne peut pas être supprimé. Dépubliez-le plutôt.";
const NOT_EMPTY_MESSAGE =
  "Ce cours contient encore des modules ou des fichiers : supprimez-les d’abord, ou dépubliez le cours.";

/** After the refusals: the review of a deleted course goes with it. */
const deleteReviews: CollectionBeforeDeleteHook = async ({ id, req }) => {
  await req.payload.delete({
    collection: "course-reviews",
    where: { course: { equals: id } },
    depth: 0,
    overrideAccess: true, // deleting the course was authorised
    req,
  });
};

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
    defaultColumns: ["title", "training", "trainer", "reviewState", "_status", "updatedAt"],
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
  endpoints: [
    courseMarkdownEndpoint,
    { path: "/:id/gaps", method: "get", handler: readCourseGaps },
  ],
  hooks: {
    beforeOperation: [trainersSaveDrafts, rememberReviewRound],
    beforeValidate: [academyOnly, ownCourse, trainerChangesCourse],
    beforeChange: [refuseIncompleteCourse],
    afterChange: [assignTrainerAtOnce, publishParts],
    afterRead: [showReview],
    beforeDelete: [
      refuseIfUsed("modules", "course", NOT_EMPTY_MESSAGE),
      refuseIfUsed("course-files", "course", NOT_EMPTY_MESSAGE),
      refuseIfUsed("enrollments", "course", FOLLOWED_MESSAGE),
      deleteReviews,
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
      admin: { defaultColumns: ["position", "title", "_status"], components: partsList },
    },
    courseMarkdownField,
    {
      name: "review",
      type: "ui",
      admin: {
        components: { Field: "/modules/lms/components/CourseReviewPanel#CourseReviewPanel" },
        disableListColumn: true,
      },
    },
    {
      // Worked out when read, from the steps of the review (review/hooks.ts, `showReview`).
      name: "reviewState",
      label: "Relecture",
      type: "select",
      virtual: true,
      options: [...REVIEW_STATES],
      access: { create: () => false, update: () => false },
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Où en est le cours entre la préparation et la publication.",
      },
    },
    {
      // The last step this screen knows. The publication sends it back (PublishCourseButton).
      name: "reviewRound",
      type: "number",
      virtual: true,
      access: { create: () => false, update: () => false },
      admin: { hidden: true },
    },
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
        components: { Label: "/modules/lms/components/TrainingLabel#TrainingLabel" },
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
      // Payload would look the account up with the rights of whoever publishes: managers read trainers only, so an account
      // that lost the role would block them. Another kind of account gains nothing here: the access rules ask for the role.
      validate: (): true => true,
      // A trainer's own courses are filled in for them.
      access: { create: managersOnlyField, update: managersOnlyField },
      admin: {
        position: "sidebar",
        allowCreate: false,
        description:
          "Le compte qui prépare ce cours. Choisi par l’académie, avec effet immédiat. Pour en ajouter un : « Utilisateurs ».",
      },
    },
  ],
};

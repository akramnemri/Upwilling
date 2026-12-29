import type { CollectionConfig } from "payload";

import { nobody } from "../../core";
import { deleteComment, managersAndTrainers, readCoursePart } from "../access";
import { academyOnly } from "../hooks";
import { MAX_REVIEW_MESSAGE, REVIEW_KINDS, REVIEW_SIDES } from "../review/definitions";
import { applyReviewRules, showAuthorName, tellAboutReview } from "../review/hooks";
import { ADMIN_GROUP } from "./fields";

/**
 * The review of the courses (Task 8.4, ADR-039): comments, and the steps that make the state of a course. Lines are added, never
 * changed. Read by the academy's managers and the course's trainer. No screen of its own: components/CourseReviewPanel.tsx
 * shows it on the course and its lessons, through this API.
 */
export const CourseReviews: CollectionConfig = {
  slug: "course-reviews",
  labels: { singular: "Relecture d’un cours", plural: "Relectures des cours" },
  disableDuplicate: true,
  defaultSort: "-id",
  admin: { group: ADMIN_GROUP, hidden: true },
  access: {
    read: readCoursePart,
    create: managersAndTrainers,
    update: nobody,
    delete: deleteComment,
  },
  hooks: {
    beforeValidate: [academyOnly, applyReviewRules],
    afterChange: [tellAboutReview],
    afterRead: [showAuthorName],
  },
  fields: [
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      required: true,
      index: true,
    },
    {
      // Emptied when the lesson is deleted: the comment stays, on the course.
      name: "lesson",
      label: "Leçon",
      type: "relationship",
      relationTo: "lessons",
      index: true,
    },
    { name: "kind", label: "Étape", type: "select", required: true, options: [...REVIEW_KINDS] },
    { name: "message", label: "Message", type: "textarea", maxLength: MAX_REVIEW_MESSAGE },
    {
      name: "side",
      label: "De la part de",
      type: "select",
      required: true,
      options: [...REVIEW_SIDES],
    },
    {
      // Emptied when the account is deleted. A number only: the rules of the accounts hide the rest from a trainer.
      name: "author",
      label: "Compte",
      type: "relationship",
      relationTo: "users",
      index: true,
    },
    // Filled in when read (review/hooks.ts, `showAuthorName`).
    { name: "authorName", label: "Nom", type: "text", virtual: true },
  ],
};

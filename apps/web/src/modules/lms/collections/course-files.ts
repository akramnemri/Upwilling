import type { CollectionConfig } from "payload";

import {
  createCoursePart,
  inAcademy,
  publishersOnly,
  readCourseContent,
  updateCoursePart,
} from "../access";
import { checkPartOfEditableCourse } from "../hooks";

/** Private downloads of a course. Local folder in the spike; R2's private bucket and signed URLs in Task 8.2. */
export const CourseFiles: CollectionConfig = {
  slug: "course-files",
  labels: { singular: "Fichier de cours", plural: "Fichiers de cours" },
  admin: {
    group: "Formation en ligne",
    useAsTitle: "filename",
    defaultColumns: ["filename", "course", "updatedAt"],
    description: "Fichiers privés : seuls les inscrits au cours peuvent les télécharger.",
  },
  access: {
    read: readCourseContent("course", false),
    create: createCoursePart,
    update: updateCoursePart,
    delete: publishersOnly,
  },
  hooks: { beforeValidate: [inAcademy], beforeChange: [checkPartOfEditableCourse] },
  upload: { mimeTypes: ["application/pdf", "application/zip", "text/plain"] },
  fields: [
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      required: true,
      index: true,
    },
  ],
};

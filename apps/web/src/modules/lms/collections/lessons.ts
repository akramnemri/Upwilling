import type { CollectionConfig, FilterOptions } from "payload";

import {
  deleteCoursePart,
  managersAndTrainers,
  readCoursePart,
  readCoursePartVersions,
  updateCoursePart,
} from "../access";
import { lessonPreviewPath } from "../definitions";
import { partsSaveDrafts } from "../draft-saves";
import { academyOnly, courseFromModule, filesOfSameCourse, lastByDefault } from "../hooks";
import { lessonEditor } from "../lesson-editor";
import { trainerChangesPart, trainerDeletesPart } from "../review/hooks";
import { ADMIN_GROUP, BY_POSITION, positionField, titleField } from "./fields";
import { lessonMarkdownEndpoint, lessonMarkdownField } from "./markdown-fields";

/** Once the lesson has a course, only that course's modules. */
const modulesOfSameCourse: FilterOptions = ({ data }) => {
  const course: unknown = (data as { course?: unknown } | undefined)?.course;
  return typeof course === "number" ? { course: { equals: course } } : true;
};

/** A lesson of a course (Task 8.1). Always saved as a draft, published with its course unless it is held back. */
export const Lessons: CollectionConfig = {
  slug: "lessons",
  labels: { singular: "Leçon", plural: "Leçons" },
  admin: {
    group: ADMIN_GROUP,
    useAsTitle: "title",
    defaultColumns: ["title", "module", "course", "position", "_status"],
    description:
      "Une leçon est publiée avec son cours. Tapez « / » dans le contenu pour ajouter un bloc (code, image, vidéo…).",
    // Opens the last saved draft, with the reader's own session (services/lesson-preview.ts).
    preview: (doc) => lessonPreviewPath(doc.id),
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
  endpoints: [lessonMarkdownEndpoint],
  hooks: {
    beforeOperation: [partsSaveDrafts],
    beforeValidate: [
      academyOnly,
      courseFromModule,
      trainerChangesPart,
      filesOfSameCourse,
      lastByDefault("lessons", "module"),
    ],
    beforeDelete: [trainerDeletesPart("lessons")],
  },
  fields: [
    titleField,
    {
      name: "content",
      label: "Contenu",
      type: "richText",
      required: true,
      localized: true,
      editor: lessonEditor,
    },
    {
      name: "review",
      type: "ui",
      admin: {
        components: { Field: "/modules/lms/components/CourseReviewPanel#LessonReviewPanel" },
        disableListColumn: true,
      },
    },
    {
      name: "module",
      label: "Module",
      type: "relationship",
      relationTo: "modules",
      required: true,
      index: true,
      filterOptions: modulesOfSameCourse,
      admin: { position: "sidebar" },
    },
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      index: true,
      admin: { position: "sidebar", readOnly: true, description: "Rempli d’après le module." },
    },
    lessonMarkdownField,
    positionField("le module"),
    {
      name: "heldBack",
      label: "Ne pas publier",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description:
          "Coché : la leçon reste en préparation quand le cours est publié. Si une version est déjà en ligne, elle le reste.",
      },
    },
  ],
};

import type { Endpoint, UIField } from "payload";

import { downloadCourse } from "../services/export-courses";
import { importLesson } from "../services/import-lesson";

/** Markdown in the admin (Task 8.5): one panel and one address on the lessons, and the same on the courses. */
export const lessonMarkdownField: UIField = {
  name: "markdownImport",
  type: "ui",
  label: "Importer du Markdown",
  admin: {
    position: "sidebar",
    disableListColumn: true,
    components: { Field: "/modules/lms/components/ImportLessonPanel#ImportLessonPanel" },
  },
};

export const lessonMarkdownEndpoint: Endpoint = {
  path: "/:id/markdown",
  method: "post",
  handler: importLesson,
};

export const courseMarkdownField: UIField = {
  name: "markdownExport",
  type: "ui",
  label: "Exporter en Markdown",
  admin: {
    position: "sidebar",
    disableListColumn: true,
    components: { Field: "/modules/lms/components/ExportCourseLink#ExportCourseLink" },
  },
};

export const courseMarkdownEndpoint: Endpoint = {
  path: "/:id/markdown",
  method: "get",
  handler: downloadCourse,
};

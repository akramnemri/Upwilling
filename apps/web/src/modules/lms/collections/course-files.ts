import { APIError, type CollectionBeforeOperationHook, type CollectionConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { managersAndTrainers, managersOnly, readCoursePart } from "../access";
import { COURSE_FILE_TYPES, courseFileProblem, courseStorageProblem } from "../definitions";
import { academyOnly, inWritableCourse } from "../hooks";
import { ADMIN_GROUP } from "./fields";

/** Before anything is written. */
const checkFile: CollectionBeforeOperationHook = ({ args, req }) => {
  const problem =
    req.file === undefined
      ? null
      : (courseStorageProblem(getEnv().DEPLOY_ENV) ?? courseFileProblem(req.file));
  if (problem !== null) {
    throw new APIError(problem, 400, undefined, true);
  }
  return args;
};

/**
 * Private files of a course: images shown in the lessons and downloads (Task 8.1, ADR-033). In a folder of their own
 * (COURSE_FILES_DIR), served by the admin behind the rules below, and to
 * learners by the academy's site (server/serve-course-file.ts).
 * A file has no draft: a trainer adds files but cannot replace one, which could be in an online lesson.
 */
export const CourseFiles: CollectionConfig = {
  slug: "course-files",
  labels: { singular: "Fichier de cours", plural: "Fichiers de cours" },
  // A copy would duplicate a private file.
  disableDuplicate: true,
  admin: {
    group: ADMIN_GROUP,
    useAsTitle: "filename",
    defaultColumns: ["filename", "course", "updatedAt"],
    description:
      "Images et documents privés des cours : PNG, JPEG, WebP, PDF ou ZIP, 8 Mo au maximum. Pour changer un fichier, ajoutez le nouveau puis choisissez-le dans la leçon.",
  },
  access: {
    read: readCoursePart,
    create: managersAndTrainers,
    update: managersOnly,
    delete: managersOnly,
  },
  hooks: {
    beforeOperation: [checkFile],
    beforeValidate: [academyOnly, inWritableCourse],
  },
  upload: {
    mimeTypes: [...COURSE_FILE_TYPES],
    // Files come from the person's computer: the server never fetches an address for them.
    pasteURL: false,
    crop: false,
    focalPoint: false,
    // No browser, proxy or CDN keeps a copy.
    modifyResponseHeaders: ({ headers }) => {
      headers.set("Cache-Control", "private, no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      return headers;
    },
  },
  fields: [
    {
      name: "course",
      label: "Cours",
      type: "relationship",
      relationTo: "courses",
      required: true,
      index: true,
      // The access rules rely on it, and so do the lessons that show the file.
      access: { update: () => false },
      admin: { description: "Ne change plus une fois le fichier ajouté." },
    },
  ],
};

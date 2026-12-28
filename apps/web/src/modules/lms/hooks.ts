import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
} from "payload";

import type { Course } from "../../payload-types";
import { siteIdOf } from "../core/payload";
import { lmsUser } from "./access";
import { LMS_SITE } from "./definitions";

const refuse = (message: string, status = 400) => new APIError(message, status, undefined, true);

type Relation = number | { id: number } | null | undefined;

const idOf = (value: Relation): number | undefined =>
  typeof value === "object" ? value?.id : value;

/** The value being saved, or the stored one when the save leaves the field out. */
function savedOrStored(field: string, data: unknown, originalDoc: unknown): number | undefined {
  const saved = (data as Record<string, Relation> | undefined)?.[field];
  return idOf(
    saved === undefined ? (originalDoc as Record<string, Relation> | undefined)?.[field] : saved,
  );
}

export const OTHER_SITE_MESSAGE =
  "Les cours appartiennent au site de l’académie. Choisissez « UpWilling Académie » dans le menu « Site », puis recommencez.";

/** Every LMS document belongs to the academy: set for trainers, checked for managers, who may work on both sites. */
export const academyOnly: CollectionBeforeValidateHook = async ({ data, originalDoc, req }) => {
  const academy = await siteIdOf(req, LMS_SITE);
  if ((await lmsUser(req))?.kind === "trainer") {
    return { ...data, tenant: academy };
  }
  const tenant = savedOrStored("tenant", data, originalDoc);
  // No site at all: core `requireSite` refuses it.
  if (tenant !== undefined && tenant !== academy) {
    throw refuse(OTHER_SITE_MESSAGE);
  }
  return data;
};

/**
 * A trainer writes in their own courses only: the course is and stays theirs, whatever they sent and whoever had it in
 * the old version they restore.
 */
export const ownCourse: CollectionBeforeValidateHook = async ({ data, req }) => {
  const user = await lmsUser(req);
  return user?.kind === "trainer" ? { ...data, trainer: user.id } : data;
};

/**
 * Who a course belongs to is a right, not content: it must not wait for a publication. Payload keeps a draft save out
 * of the main row, which is the one the access rules read, so the trainer is copied there at once.
 */
export const assignTrainerAtOnce: CollectionAfterChangeHook<Course> = async ({
  doc,
  operation,
  previousDoc,
  req,
}) => {
  const trainer = idOf(doc.trainer) ?? null;
  if (operation === "update" && trainer !== (idOf(previousDoc.trainer) ?? null)) {
    await req.payload.db.updateOne({
      collection: "courses",
      id: doc.id,
      data: { trainer },
      req,
      returning: false,
    });
  }
  return doc;
};

export const NOT_YOUR_COURSE_MESSAGE = "Ce cours n’existe pas ou ne vous est pas attribué.";

/** Same answer for « does not exist » and « is someone else's ». */
async function requireCourse(req: PayloadRequest, courseId: number | undefined): Promise<void> {
  const user = await lmsUser(req);
  const { totalDocs } = await req.payload.count({
    collection: "courses",
    where: {
      and: [
        { id: { equals: courseId ?? 0 } },
        ...(user?.kind === "trainer" ? [{ trainer: { equals: user.id } }] : []),
      ],
    },
    overrideAccess: true, // the condition above is the access rule
    req,
  });
  if (totalDocs === 0) {
    throw refuse(courseId === undefined ? "Choisissez le cours." : NOT_YOUR_COURSE_MESSAGE);
  }
}

/** Modules and files: in a course the person may write. The course never changes afterwards (field access). */
export const inWritableCourse: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  await requireCourse(req, savedOrStored("course", data, originalDoc));
  return data;
};

/** `lessons.course` is copied from the module, so the access rules read one field. A lesson never changes course. */
export const courseFromModule: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  const moduleId = savedOrStored("module", data, originalDoc);
  if (moduleId === undefined) {
    throw refuse("Choisissez le module de la leçon.");
  }
  const parent = await req.payload.findByID({
    collection: "modules",
    id: moduleId,
    select: { course: true },
    depth: 0,
    overrideAccess: true, // the course found is checked just below
    disableErrors: true,
    req,
  });
  const course = idOf(parent?.course);
  await requireCourse(req, course ?? 0);
  const current = idOf((originalDoc as { course?: Relation } | undefined)?.course);
  if (current !== undefined && current !== course) {
    throw refuse("Choisissez un module du même cours : une leçon ne change pas de cours.");
  }
  return { ...data, course };
};

/** Without a number, a new module or lesson goes last. */
export function lastByDefault(
  collection: "modules" | "lessons",
  parentField: "course" | "module",
): CollectionBeforeValidateHook {
  return async ({ data, originalDoc, req }) => {
    const position: unknown =
      (data as { position?: unknown } | undefined)?.position ??
      (originalDoc as { position?: unknown } | undefined)?.position;
    if (typeof position === "number") {
      return { ...data, position };
    }
    const { docs } = await req.payload.find({
      collection,
      where: { [parentField]: { equals: savedOrStored(parentField, data, originalDoc) } },
      draft: true, // the order being prepared, not the one online
      sort: "-position",
      select: { position: true },
      depth: 0,
      limit: 1,
      overrideAccess: true, // only a number is read, in a course checked before
      req,
    });
    return { ...data, position: (docs[0]?.position ?? 0) + 1 };
  };
}

/** Files used by the blocks of a rich text, at any depth. */
function usedFileIds(node: unknown, found = new Set<number>()): Set<number> {
  if (Array.isArray(node)) {
    node.forEach((child) => usedFileIds(child, found));
  } else if (typeof node === "object" && node !== null) {
    const { blockType, file } = node as { blockType?: unknown; file?: Relation };
    const id = blockType === "figure" || blockType === "resource" ? idOf(file) : undefined;
    if (id !== undefined) {
      found.add(id);
    }
    Object.values(node).forEach((child) => usedFileIds(child, found));
  }
  return found;
}

/** The picker only offers the course's files; this keeps direct calls to the API to the same rule, drafts included. */
export const filesOfSameCourse: CollectionBeforeValidateHook = async ({ data, req }) => {
  const { content, course } = (data ?? {}) as { content?: unknown; course?: number };
  const ids = [...usedFileIds(content)];
  if (ids.length === 0) {
    return data;
  }
  const { totalDocs } = await req.payload.count({
    collection: "course-files",
    where: { and: [{ id: { in: ids } }, { course: { equals: course } }] },
    overrideAccess: true, // an integrity rule, whoever writes
    req,
  });
  if (totalDocs !== ids.length) {
    throw refuse(
      "Un fichier de cette leçon n’existe plus ou vient d’un autre cours. Ajoutez-le aux fichiers de ce cours, puis choisissez-le de nouveau.",
    );
  }
  return data;
};

/**
 * Refuses to delete a course or a module that still has content, instead of leaving orphans. Looks at what is online and
 * at what is being prepared: a lesson may have changed module in between.
 */
export function refuseIfUsed(
  collection: "modules" | "lessons" | "course-files",
  field: "course" | "module",
  message: string,
): CollectionBeforeDeleteHook {
  const live = collection === "course-files" ? [] : [{ _status: { equals: "published" } }];
  return async ({ id, req }) => {
    for (const draft of [false, true]) {
      const { docs } = await req.payload.find({
        collection,
        where: { and: [{ [field]: { equals: id } }, ...(draft ? [] : live)] },
        draft,
        select: {},
        depth: 0,
        limit: 1,
        pagination: false,
        overrideAccess: true, // an integrity rule, whoever deletes
        req,
      });
      if (docs.length > 0) {
        throw refuse(message);
      }
    }
  };
}

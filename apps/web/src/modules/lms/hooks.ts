import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
} from "payload";

import type { Course, Lesson } from "../../payload-types";
import { lmsActor } from "./access";
import { isEditableState, reviewProblem, type ReviewState } from "./review";

const refuse = (message: string, status = 400) => new APIError(message, status, null, true);

/** Set while a course publishes its modules and lessons: the only way a part becomes published. */
const CASCADE = "lmsPublishingCourse";

/**
 * A save without `draft: true` writes the live document, and `_status: "draft"` takes it offline. Payload's admin
 * always sends the flag; a direct API call may not. Whoever cannot publish therefore always saves a draft version.
 */
export const authorsSaveDrafts: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  if ((operation !== "create" && operation !== "update") || req.user === null) {
    return args;
  }
  return (await lmsActor(req)).kind === "publisher" ? args : { ...args, draft: true };
};

/** Same for modules and lessons, for every account: only the course's publication changes the live version. */
export const partsSaveDrafts: CollectionBeforeOperationHook = ({ args, operation, req }) =>
  (operation === "create" || operation === "update") &&
  req.user !== null &&
  req.context[CASCADE] !== true
    ? { ...args, draft: true }
    : args;

/** A trainer's new course is theirs; the `trainer` field itself is staff-only. */
export const ownNewCourse: CollectionBeforeValidateHook = async ({ data, operation, req }) => {
  const actor = await lmsActor(req);
  return operation === "create" && actor.kind === "trainer" ? { ...data, trainer: actor.id } : data;
};

export const checkReview: CollectionBeforeChangeHook<Course> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (req.user === null) {
    return data; // seeds and scripts acting as the system
  }
  const actor = (await lmsActor(req)).kind === "publisher" ? "publisher" : "author";
  const from: ReviewState =
    operation === "create" ? "draft" : (originalDoc?.reviewStatus ?? "draft");
  const problem = reviewProblem({
    actor,
    from,
    to: data.reviewStatus ?? from,
    publishing: (data._status ?? originalDoc?._status) === "published",
    note: data.reviewNote,
  });
  if (problem !== null) {
    throw refuse(problem);
  }
  return data;
};

const idOf = (value: number | { id: number } | null | undefined): number | undefined =>
  typeof value === "object" ? value?.id : value;

/** Throws unless the account may change the content of this course now. */
async function requireEditableCourse(req: PayloadRequest, courseId: number): Promise<void> {
  const actor = await lmsActor(req);
  const course = await req.payload.findByID({
    collection: "courses",
    id: courseId,
    draft: true, // the review state of the version being prepared, not of the live one
    depth: 0,
    overrideAccess: true, // ownership is checked just below
    disableErrors: true,
    req,
  });
  if (course === null || (actor.kind === "trainer" && idOf(course.trainer) !== actor.id)) {
    throw refuse("Ce cours n'existe pas ou ne vous est pas attribué.", 403);
  }
  if (!isEditableState(course.reviewStatus)) {
    throw refuse("Repassez d'abord le cours en brouillon pour modifier son contenu.");
  }
}

type Part = { course?: number | { id: number } | null };

export const checkPartOfEditableCourse: CollectionBeforeChangeHook = async ({
  data,
  originalDoc,
  req,
}) => {
  if (req.user === null || req.context[CASCADE] === true) {
    return data;
  }
  const next = idOf((data as Part).course);
  const previous = idOf((originalDoc as Part | undefined)?.course);
  if (next === undefined && previous === undefined) {
    throw refuse("Choisissez d'abord le cours.");
  }
  for (const id of new Set([next, previous])) {
    if (id !== undefined) {
      await requireEditableCourse(req, id);
    }
  }
  return data;
};

/** `lesson.course` always follows the lesson's module, so access rules need one field only. */
export const courseFromModule: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  const moduleId = idOf(
    (data as Partial<Lesson> | undefined)?.module ?? (originalDoc as Lesson | undefined)?.module,
  );
  if (moduleId === undefined) {
    throw refuse("Choisissez le module de la leçon.");
  }
  const parent = await req.payload.findByID({
    collection: "modules",
    id: moduleId,
    draft: true,
    depth: 0,
    overrideAccess: true, // the course found is then checked by checkPartOfEditableCourse
    disableErrors: true,
    req,
  });
  if (parent === null) {
    throw refuse("Ce module n'existe pas.");
  }
  return { ...data, course: idOf(parent.course) };
};

/** Publishing a course publishes the latest version of its modules and lessons, in the same transaction (D2). */
export const publishParts: CollectionAfterChangeHook<Course> = async ({ doc, req }) => {
  if (doc._status !== "published") {
    return doc;
  }
  req.context[CASCADE] = true;
  try {
    for (const collection of ["modules", "lessons"] as const) {
      const { docs } = await req.payload.find({
        collection,
        where: { course: { equals: doc.id } },
        draft: true,
        select: {},
        depth: 0,
        pagination: false,
        overrideAccess: true, // publishing the course was authorised; its parts follow
        req,
      });
      for (const part of docs) {
        await req.payload.update({
          collection,
          id: part.id,
          data: { _status: "published" },
          depth: 0,
          overrideAccess: true,
          req,
        });
      }
    }
  } finally {
    delete req.context[CASCADE];
  }
  return doc;
};

/** Refuses to delete a course or module that still has content, instead of leaving orphans. */
export function refuseIfNotEmpty(
  child: "modules" | "lessons",
  field: "course" | "module",
  message: string,
): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    const { totalDocs } = await req.payload.count({
      collection: child,
      where: { [field]: { equals: id } },
      overrideAccess: true, // an integrity rule, whoever deletes
      req,
    });
    if (totalDocs > 0) {
      throw refuse(message);
    }
  };
}

/** A part of a course under review cannot be deleted either. */
export function checkDeletable(collection: "modules" | "lessons"): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    if (req.user === null) {
      return;
    }
    const part = await req.payload.findByID({
      collection,
      id,
      depth: 0,
      overrideAccess: true, // the delete rule already filtered the document
      req,
    });
    const course = idOf(part.course);
    if (course !== undefined) {
      await requireEditableCourse(req, course);
    }
  };
}

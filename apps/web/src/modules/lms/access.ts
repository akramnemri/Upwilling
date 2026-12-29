import type { Access, FieldAccess, PayloadRequest, Where } from "payload";

import { worksOnSite } from "../core/payload";
import { hasRole } from "../core/access/roles";
import { LMS_SITE } from "./definitions";
import { lastSteps } from "./review/course-review";

/**
 * Who does what in the LMS (Task 8.1). Two kinds of people, everyone else is refused everything:
 * - `manager`: super admins and the academy's managers. They write everything, and they alone publish;
 * - `trainer`: their own courses, always as drafts (draft-saves.ts), and not while one is being reviewed (Task 8.4).
 *
 * The multi-tenant plugin adds « on one of your sites » on top. A trainer therefore needs the academy in the sites of
 * their account, where the row gives no staff right (core `siteIdsWithRole`); without it they see nothing.
 *
 * What learners read is not here: services/course-access.ts adds it on top of these rules, for reading only
 * (`accessResultOverride` in payload.config.ts), as they have no site.
 */
export type LmsUser = { readonly kind: "manager" | "trainer"; readonly id: number };

export async function lmsUser(req: PayloadRequest): Promise<LmsUser | null> {
  const { user } = req;
  if (user === null) {
    return null;
  }
  if (await worksOnSite(req, LMS_SITE, "manager")) {
    return { kind: "manager", id: user.id };
  }
  return hasRole(user, "trainer") ? { kind: "trainer", id: user.id } : null;
}

/** Ids of the trainer's courses. `courses.trainer` is never a draft value (hooks.ts, `assignTrainerAtOnce`). */
async function ownCourseIds(req: PayloadRequest, trainer: number): Promise<number[]> {
  const { docs } = await req.payload.find({
    collection: "courses",
    where: { trainer: { equals: trainer } },
    select: {},
    depth: 0,
    pagination: false,
    overrideAccess: true, // this query is what decides the access
    req,
  });
  return docs.map(({ id }) => id);
}

/**
 * Their courses, except those submitted for review: the admin then shows them without « Enregistrer ». The hooks check again
 * under a lock (review/hooks.ts), for a change that crosses a submission.
 */
async function editableCourseIds(req: PayloadRequest, trainer: number): Promise<number[]> {
  const ids = await ownCourseIds(req, trainer);
  const steps = await lastSteps(req, ids);
  return ids.filter((id) => steps.get(id)?.kind !== "submitted");
}

/** Managers: everything. Trainers: what `own` selects among their courses. */
function managersAnd(own: (courseIds: number[]) => Where, courseIds = ownCourseIds): Access {
  return async ({ req }) => {
    const user = await lmsUser(req);
    if (user === null) {
      return false;
    }
    return user.kind === "manager" ? true : own(await courseIds(req, user.id));
  };
}

export const managersOnly: Access = async ({ req }) => (await lmsUser(req))?.kind === "manager";

export const managersOnlyField: FieldAccess = async ({ req }) =>
  (await lmsUser(req))?.kind === "manager";

/** Trainers may create too; the hooks then check the course they write in. */
export const managersAndTrainers: Access = async ({ req }) => (await lmsUser(req)) !== null;

export const readCourse = managersAnd((ids) => ({ id: { in: ids } }));
export const readCourseVersions = managersAnd((ids) => ({ parent: { in: ids } }));
export const readCoursePart = managersAnd((ids) => ({ course: { in: ids } }));
export const readCoursePartVersions = managersAnd((ids) => ({ "version.course": { in: ids } }));

const editCourse = managersAnd((ids) => ({ id: { in: ids } }), editableCourseIds);
const editCoursePart = managersAnd((ids) => ({ course: { in: ids } }), editableCourseIds);

const isPublishing = (data: unknown): boolean =>
  typeof data === "object" && data !== null && "_status" in data && data._status === "published";

/** A refusal here also hides « Publier » in the admin. */
export const updateCourse: Access = async (args) => {
  const result = await editCourse(args);
  return result === true || !isPublishing(args.data) ? result : false;
};

/** Modules and lessons are published with their course, never on their own, whoever asks. */
export const updateCoursePart: Access = (args) =>
  isPublishing(args.data) ? false : editCoursePart(args);

/** A trainer may remove what never went online. */
export const deleteCoursePart = managersAnd(
  (ids) => ({ and: [{ course: { in: ids } }, { _status: { equals: "draft" } }] }),
  editableCourseIds,
);

/** A manager may remove a comment, never a step: the state of the course follows from them. */
export const deleteComment: Access = async (args) =>
  (await managersOnly(args)) ? { kind: { equals: "comment" } } : false;

import type { Access, FieldAccess, PayloadRequest, Where } from "payload";

import { worksOnSite } from "../core/payload";
import { hasRole } from "../core/access/roles";
import { LMS_SITE } from "./definitions";

/**
 * Who does what in the LMS (Task 8.1). Two kinds of people, everyone else is refused everything:
 * - `manager`: super admins and the academy's managers. They write everything, and they alone publish;
 * - `trainer`: their own courses, always as drafts (draft-saves.ts).
 *
 * The multi-tenant plugin adds « on one of your sites » on top. A trainer therefore needs the academy in the sites of
 * their account, where the row gives no staff right (core `siteIdsWithRole`); without it they see nothing.
 *
 * Learners come with Task 8.2: `read` gives them the published content of the courses they are enrolled in, and the
 * plugin's condition is lifted for them (`accessResultOverride` in payload.config.ts), as they have no site.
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

/** Managers: everything. Trainers: what `own` selects among their courses. */
function managersAnd(own: (courseIds: number[]) => Where): Access {
  return async ({ req }) => {
    const user = await lmsUser(req);
    if (user === null) {
      return false;
    }
    return user.kind === "manager" ? true : own(await ownCourseIds(req, user.id));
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

const isPublishing = (data: unknown): boolean =>
  typeof data === "object" && data !== null && "_status" in data && data._status === "published";

/** A refusal here also hides « Publier » in the admin. */
export const updateCourse: Access = async (args) => {
  const result = await readCourse(args);
  return result === true || !isPublishing(args.data) ? result : false;
};

/** Modules and lessons are published with their course, never on their own, whoever asks. */
export const updateCoursePart: Access = (args) =>
  isPublishing(args.data) ? false : readCoursePart(args);

/** A trainer may remove what never went online. */
export const deleteCoursePart = managersAnd((ids) => ({
  and: [{ course: { in: ids } }, { _status: { equals: "draft" } }],
}));

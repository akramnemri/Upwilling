import type {
  Access,
  CollectionBeforeValidateHook,
  FieldAccess,
  PayloadRequest,
  Where,
} from "payload";

import { isSuperAdmin } from "../core";
import { hasRole, siteIdsWithRole, type AccessUser } from "../core/access/roles";

/**
 * Who a request is for the LMS (Essai 5). The LMS belongs to the academy only.
 * The multi-tenant plugin's own access wrapper is off for these collections (`useTenantAccess: false`): it refuses
 * everything to an account with no site, which is every learner. These rules replace it, and `inAcademy` fixes the
 * site of every document on the server.
 */
export type LmsActor =
  { kind: "publisher" | "editor" | "trainer" | "learner"; id: number } | { kind: "none" };

let academyId: number | undefined;

/** The academy's tenant id (created by a migration, never changes). */
export async function academyTenantId(req: PayloadRequest): Promise<number> {
  if (academyId === undefined) {
    // System lookup: the slug is a constant and an id reveals nothing.
    const { docs } = await req.payload.find({
      collection: "tenants",
      where: { slug: { equals: "upwilling" } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
    });
    if (docs[0] === undefined) {
      throw new Error("tenant 'upwilling' is missing: run the migrations");
    }
    academyId = docs[0].id;
  }
  return academyId;
}

export async function lmsActor(req: PayloadRequest): Promise<LmsActor> {
  const user = req.user as (AccessUser & { id: number }) | null;
  if (user === null) {
    return { kind: "none" };
  }
  if (isSuperAdmin(user)) {
    return { kind: "publisher", id: user.id };
  }
  const academy = await academyTenantId(req);
  if (siteIdsWithRole(user, "manager").includes(academy)) {
    return { kind: "publisher", id: user.id };
  }
  if (siteIdsWithRole(user, "editor").includes(academy)) {
    return { kind: "editor", id: user.id };
  }
  return { kind: hasRole(user, "trainer") ? "trainer" : "learner", id: user.id };
}

const isStaff = (actor: LmsActor) => actor.kind === "publisher" || actor.kind === "editor";

/** Every LMS document belongs to the academy, whatever the client sent. Runs for drafts too, unlike validation. */
export const inAcademy: CollectionBeforeValidateHook = async ({ data, req }) => ({
  ...data,
  tenant: await academyTenantId(req),
});

/** Ids of the courses a trainer owns. */
async function ownCourseIds(req: PayloadRequest, trainer: number): Promise<number[]> {
  const { docs } = await req.payload.find({
    collection: "courses",
    where: { trainer: { equals: trainer } },
    select: {},
    depth: 0,
    pagination: false,
    overrideAccess: true, // computes the access rule itself
    req,
  });
  return docs.map((course) => course.id);
}

/** Ids of the published courses the account is enrolled in today. */
export async function enrolledCourseIds(req: PayloadRequest, user: number): Promise<number[]> {
  const { docs } = await req.payload.find({
    collection: "enrollments",
    where: {
      and: [
        { user: { equals: user } },
        { status: { equals: "active" } },
        { "course._status": { equals: "published" } },
        {
          or: [
            { expiresAt: { exists: false } },
            { expiresAt: { greater_than: new Date().toISOString() } },
          ],
        },
      ],
    },
    select: { course: true },
    depth: 0,
    pagination: false,
    overrideAccess: true, // computes the access rule itself
    req,
  });
  return docs.map((row) => (typeof row.course === "object" ? row.course.id : row.course));
}

type CourseField = "id" | "course";

/** Staff: everything. Trainer: own courses, drafts included. Enrolled account: published content only. */
export function readCourseContent(field: CourseField, hasDrafts = true): Access {
  return async ({ req }) => {
    const actor = await lmsActor(req);
    if (actor.kind === "none") {
      return false;
    }
    if (isStaff(actor)) {
      return true;
    }
    const enrolled: Where = { [field]: { in: await enrolledCourseIds(req, actor.id) } };
    const learner: Where = hasDrafts
      ? { and: [enrolled, { _status: { equals: "published" } }] }
      : enrolled;
    return actor.kind === "trainer"
      ? { or: [{ [field]: { in: await ownCourseIds(req, actor.id) } }, learner] }
      : learner;
  };
}

/** Version history: staff and the course's trainer. */
export function readCourseVersions(field: "parent" | "version.course"): Access {
  return async ({ req }) => {
    const actor = await lmsActor(req);
    if (isStaff(actor)) {
      return true;
    }
    return actor.kind === "trainer"
      ? { [field]: { in: await ownCourseIds(req, actor.id) } }
      : false;
  };
}

const isPublishing = (data: unknown): boolean =>
  typeof data === "object" && data !== null && "_status" in data && data._status === "published";

/** Staff and trainers create; only publishers may create or save a course as published. */
export const createCourse: Access = async ({ data, req }) => {
  const actor = await lmsActor(req);
  return actor.kind === "publisher" || (isAuthor(actor) && !isPublishing(data));
};

const isAuthor = (actor: LmsActor) => actor.kind === "editor" || actor.kind === "trainer";

export const updateCourse: Access = async ({ data, req }) => {
  const actor = await lmsActor(req);
  if (actor.kind === "publisher") {
    return true;
  }
  if (!isAuthor(actor) || isPublishing(data)) {
    return false;
  }
  return actor.kind === "editor" ? true : { trainer: { equals: (actor as { id: number }).id } };
};

/** Modules, lessons: never published on their own, always with their course (D2). */
export const createCoursePart: Access = async ({ data, req }) => {
  const actor = await lmsActor(req);
  return (isStaff(actor) || actor.kind === "trainer") && !isPublishing(data);
};

export const updateCoursePart: Access = async ({ data, req }) => {
  const actor = await lmsActor(req);
  if (isPublishing(data)) {
    return false;
  }
  if (isStaff(actor)) {
    return true;
  }
  return actor.kind === "trainer" ? { course: { in: await ownCourseIds(req, actor.id) } } : false;
};

export const publishersOnly: Access = async ({ req }) => (await lmsActor(req)).kind === "publisher";

/** Deleting a part: publishers; a trainer only what was never published in their own courses. */
export const deleteCoursePart: Access = async ({ req }) => {
  const actor = await lmsActor(req);
  if (actor.kind === "publisher") {
    return true;
  }
  return actor.kind === "trainer"
    ? {
        and: [
          { course: { in: await ownCourseIds(req, actor.id) } },
          { _status: { equals: "draft" } },
        ],
      }
    : false;
};

/** Enrollments and progress: staff managers see all, everyone else their own. */
export const ownOrPublisher: Access = async ({ req }) => {
  const actor = await lmsActor(req);
  if (actor.kind === "publisher") {
    return true;
  }
  return actor.kind === "none" ? false : { user: { equals: actor.id } };
};

export const publisherField: FieldAccess = async ({ req }) =>
  (await lmsActor(req)).kind === "publisher";

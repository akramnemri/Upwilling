import { isolateObjectProperty, type AccessResult, type PayloadRequest, type Where } from "payload";

import { featuresFromSettings, PUBLISHED } from "../../core";
import { LMS_SITE } from "../definitions";
import { usedFileIds } from "../used-files";

/**
 * Who may follow a course (Task 8.2, ADR-035). `followedCourseIds` is the only place that decides: the rules of the courses,
 * modules, lessons and files below all ask it, so a page, a download and a direct call to the API get the same answer.
 *
 * Asked again at every request, never cached: an access that ends or is withdrawn stops at once.
 */

/** The academy's switch, read in the caller's transaction. Unreadable settings are an error, never an open door. */
export async function onlineCoursesOpen(req: PayloadRequest): Promise<boolean> {
  const { docs } = await req.payload.find({
    collection: "site-settings",
    where: { "tenant.slug": { equals: LMS_SITE } },
    select: { features: true },
    depth: 0,
    limit: 1,
    overrideAccess: true, // public values
    req,
  });
  return featuresFromSettings(docs[0]?.features).onlineCourses;
}

/** The published courses this account may follow now: from the start, included, to the end, excluded. */
export async function followedCourseIds(
  req: PayloadRequest,
  now: Date = new Date(),
): Promise<number[]> {
  const { user } = req;
  if (user === null || !(await onlineCoursesOpen(req))) {
    return [];
  }
  const enrollments = await req.payload.find({
    collection: "enrollments",
    where: {
      and: [
        { learner: { equals: user.id } },
        { status: { equals: "active" } },
        { startsAt: { less_than_equal: now.toISOString() } },
        { or: [{ endsAt: { exists: false } }, { endsAt: { greater_than: now.toISOString() } }] },
      ],
    },
    select: { course: true },
    depth: 0,
    pagination: false,
    overrideAccess: true, // this query is what decides the access
    req,
  });
  if (enrollments.docs.length === 0) {
    return [];
  }
  const courses = await req.payload.find({
    collection: "courses",
    where: { and: [{ id: { in: enrollments.docs.map(({ course }) => course) } }, PUBLISHED] },
    select: {},
    depth: 0,
    pagination: false,
    overrideAccess: true, // same
    req,
  });
  return courses.docs.map(({ id }) => id);
}

/**
 * What a learner reads. `_status` matters twice: it hides what is not online, and Payload adds it to its search for a newer
 * draft (`?draft=true`), which then finds none.
 */
export type LearnerRule = (req: PayloadRequest) => Promise<Where | false>;

const whenFollowing =
  (rule: (courseIds: number[], req: PayloadRequest) => Where | Promise<Where>): LearnerRule =>
  async (req) => {
    const ids = await followedCourseIds(req);
    return ids.length === 0 ? false : rule(ids, req);
  };

export const followedCourses = whenFollowing((ids) => ({ and: [{ id: { in: ids } }, PUBLISHED] }));

const publishedPartOf = (ids: number[]): Where => ({ and: [{ course: { in: ids } }, PUBLISHED] });
export const followedCourseParts = whenFollowing(publishedPartOf);

/**
 * Only the files that a published lesson shows: one added for a lesson in preparation stays hidden, although its number is
 * easy to guess. Reads the lessons of the courses followed, a few dozen at most.
 */
export const followedCourseFiles = whenFollowing(async (ids, req) => {
  const { docs } = await req.payload.find({
    collection: "lessons",
    where: publishedPartOf(ids),
    select: { content: true },
    locale: "all",
    depth: 0,
    pagination: false,
    overrideAccess: true, // only the numbers of the files are kept
    // Payload writes « all » into the request it is given. Left there, the admin redirects a learner without end.
    req: isolateObjectProperty(req, ["locale", "fallbackLocale"]),
  });
  return { and: [{ course: { in: ids } }, { id: { in: [...usedFileIds(docs)] } }] };
});

/**
 * For the multi-tenant plugin, which refuses everything to an account without a site: adds what the person follows to what
 * their role lets them read. Reading only; versions, which hold the drafts, are another action.
 */
export const orFollowed =
  (rule: LearnerRule) =>
  async ({
    accessKey,
    accessResult,
    req,
  }: {
    accessKey: string;
    accessResult: AccessResult;
    req: PayloadRequest;
  }): Promise<AccessResult> => {
    if (accessKey !== "read" || accessResult === true) {
      return accessResult;
    }
    const followed = await rule(req);
    if (accessResult === false || followed === false) {
      return accessResult === false ? followed : accessResult;
    }
    return { or: [accessResult, followed] };
  };

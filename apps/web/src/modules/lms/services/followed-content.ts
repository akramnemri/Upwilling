import { createLocalReq, type Payload, type TypedUser, type Where } from "payload";

import type { CourseFile, Lesson } from "../../../payload-types";
import { parseLessonId as parseId } from "../definitions";
import { followedCourseFiles, followedCourseParts, type LearnerRule } from "./course-access";

/**
 * What a learner opens on the academy's site (Task 8.2). Read with the person's own rights, and only what they follow: a manager or
 * a trainer who follows nothing gets nothing here, they have the preview. Unknown and refused give the same null.
 */
async function whatIsFollowed(payload: Payload, user: TypedUser, rawId: string, rule: LearnerRule) {
  const id = parseId(rawId);
  if (id === null) {
    return null;
  }
  const req = await createLocalReq({ user }, payload);
  const followed = await rule(req);
  return followed === false
    ? null
    : {
        where: { and: [{ id: { equals: id } }, followed] } as Where,
        limit: 1,
        user,
        overrideAccess: false,
        req,
      };
}

/** The lesson as it is online, with the files of its blocks. */
export async function findFollowedLesson(
  payload: Payload,
  user: TypedUser,
  rawId: string,
): Promise<Lesson | null> {
  const query = await whatIsFollowed(payload, user, rawId, followedCourseParts);
  return query === null
    ? null
    : ((await payload.find({ collection: "lessons", depth: 1, ...query })).docs[0] ?? null);
}

export async function findFollowedFile(
  payload: Payload,
  user: TypedUser,
  rawId: string,
): Promise<CourseFile | null> {
  const query = await whatIsFollowed(payload, user, rawId, followedCourseFiles);
  return query === null
    ? null
    : ((await payload.find({ collection: "course-files", depth: 0, ...query })).docs[0] ?? null);
}

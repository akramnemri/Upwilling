import type { TypedUser } from "payload";

import { getPayloadClient } from "../../../lib/payload-client";
import type { Lesson } from "../../../payload-types";
import { parseLessonId } from "../definitions";

export type LessonPreview = {
  readonly lesson: Lesson;
  readonly moduleTitle: string | null;
  readonly courseTitle: string | null;
};

/**
 * The latest version of a lesson, draft included, or null. Read with the rights of `user`: managers of the academy, and
 * the trainer of the course. Everyone else gets the same null, so the answer never tells whether a lesson exists.
 */
export async function findLessonPreview(
  user: TypedUser | null,
  rawId: string,
): Promise<LessonPreview | null> {
  const id = parseLessonId(rawId);
  if (user === null || id === null) {
    return null;
  }
  const payload = await getPayloadClient();
  const lesson = await payload.findByID({
    collection: "lessons",
    id,
    draft: true,
    depth: 1, // the files of the blocks, and the titles of the module and course
    user,
    overrideAccess: false,
    disableErrors: true,
  });
  if (lesson === null) {
    return null;
  }
  const { module: parent, course } = lesson;
  return {
    lesson,
    moduleTitle: typeof parent === "object" ? (parent?.title ?? null) : null,
    courseTitle: typeof course === "object" ? (course?.title ?? null) : null,
  };
}

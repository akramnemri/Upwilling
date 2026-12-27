import type { Payload, TypedUser } from "payload";

import type { Lesson } from "../../../payload-types";

/** A lesson the account may read (enrolled, published), or null. Payload's access rules decide. */
export async function findLessonFor(
  payload: Payload,
  user: TypedUser,
  id: number,
): Promise<Lesson | null> {
  return payload.findByID({
    collection: "lessons",
    id,
    depth: 1, // course title and downloadable files, each checked against its own access rule
    user,
    overrideAccess: false,
    disableErrors: true,
  });
}

export async function isLessonComplete(
  payload: Payload,
  user: TypedUser,
  lesson: number,
): Promise<boolean> {
  const { totalDocs } = await payload.count({
    collection: "progress",
    where: { and: [{ user: { equals: user.id } }, { lesson: { equals: lesson } }] },
    user,
    overrideAccess: false,
  });
  return totalDocs > 0;
}

/** Marks a lesson as finished once; false when the account has no access to it. Safe to call twice, even at once. */
export async function completeLesson(
  payload: Payload,
  user: TypedUser,
  id: number,
): Promise<boolean> {
  const lesson = await findLessonFor(payload, user, id);
  const course = typeof lesson?.course === "object" ? lesson.course?.id : lesson?.course;
  if (lesson === null || course === undefined) {
    return false;
  }
  if (await isLessonComplete(payload, user, id)) {
    return true;
  }
  try {
    await payload.create({
      collection: "progress",
      data: { user: user.id, lesson: id, course, completedAt: new Date().toISOString(), tenant: 0 },
      overrideAccess: true, // nobody writes progress directly; access to the lesson was checked above
    });
  } catch (error) {
    // Two clicks at once: the unique index kept one row, which is the wanted result.
    if (!(await isLessonComplete(payload, user, id))) {
      throw error;
    }
  }
  return true;
}

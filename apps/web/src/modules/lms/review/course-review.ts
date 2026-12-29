import { sql } from "@payloadcms/db-postgres";
import type { PayloadRequest, Where } from "payload";

import type { Course, CourseReview } from "../../../payload-types";
import { transactionSql } from "../../commerce/server";
import { siteIdOf } from "../../core/payload";
import { LMS_SITE } from "../definitions";
import { reviewStateOf, type ReviewKind, type ReviewState } from "./definitions";

/**
 * Where the review of a course stands (Task 8.4, ADR-039). The steps are never changed nor deleted, and the last one gives
 * the state. It is therefore not a field of the course, which would follow its drafts and come back with an old version.
 */
export type ReviewStep = Pick<CourseReview, "id" | "kind" | "createdAt">;

/**
 * Every trainer's change, every step and every publication takes this lock first, then reads the last step: whichever comes
 * second sees what the first one did. Needs a transaction. « NO KEY »: rows that only refer to the course are not held up.
 */
export async function lockCourse(req: PayloadRequest, courseId: number): Promise<void> {
  await transactionSql(
    req,
    sql`SELECT "id" FROM "courses" WHERE "id" = ${courseId} FOR NO KEY UPDATE`,
  );
}

/** The last step of each course, of all of them without `courseIds`. A course without any was never submitted. */
export async function lastSteps(
  req: PayloadRequest,
  courseIds?: number[],
): Promise<Map<number, ReviewStep>> {
  const steps: Where = { kind: { not_equals: "comment" } };
  const { docs } = await req.payload.find({
    collection: "course-reviews",
    where: courseIds === undefined ? steps : { and: [steps, { course: { in: courseIds } }] },
    select: { course: true, kind: true, createdAt: true },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true, // these steps decide what a person may do
    req,
  });
  return new Map(
    docs.map(({ course, ...step }) => [typeof course === "object" ? course.id : course, step]),
  );
}

export async function courseReview(
  req: PayloadRequest,
  courseId: number,
): Promise<{ step: ReviewStep | undefined; state: ReviewState; trainer: number | null }> {
  const steps = await lastSteps(req, [courseId]);
  // The online row: the state never depends on a draft.
  const live: Pick<Course, "_status" | "trainer"> | null = await req.payload.db.findOne<Course>({
    collection: "courses",
    where: { id: { equals: courseId } },
    select: { _status: true, trainer: true },
    req,
  });
  const step = steps.get(courseId);
  const trainer = live?.trainer ?? null;
  return {
    step,
    state: reviewStateOf(step?.kind, live?._status === "published"),
    trainer: typeof trainer === "object" ? (trainer?.id ?? null) : trainer,
  };
}

/** A step the application records itself: people ask for the others through the collection (collections/course-reviews.ts). */
export async function recordStep(
  req: PayloadRequest,
  courseId: number,
  kind: Extract<ReviewKind, "resumed" | "published">,
  side: CourseReview["side"],
): Promise<number> {
  // Payload types what its adapter returns as `any`; it is the stored row.
  const step = (await req.payload.db.create({
    collection: "course-reviews",
    data: {
      tenant: await siteIdOf(req, LMS_SITE),
      course: courseId,
      kind,
      side,
      author: req.user?.id ?? null,
    },
    req,
  })) as Pick<CourseReview, "id">;
  return step.id;
}

import { sql } from "@payloadcms/db-postgres";
import type { Payload, TypedUser } from "payload";

import { inTransaction, transactionSql } from "../../commerce/server";
import { parseLessonId } from "../definitions";
import { addMonths } from "../enrollments/definitions";
import { PROGRESS_RETENTION_MONTHS } from "../learner/rules";
import { followedCourseParts } from "./course-access";
import { countCourseProgress, countCourseStarted } from "./learning-events";

/**
 * What a person opened and finished (Task 8.3, ADR-038): plain SQL on `lesson_progress`, a table Payload does not know, so that no
 * admin list and no API shows it. One row per account and lesson, each write a single statement: two tabs never lose or
 * double anything. Only facts are stored; percentages come from the lessons online when the page is shown (learner/rules.ts).
 */

export type LessonProgress = { lesson: number; openedAt: Date; doneAt: Date | null };

export async function readProgress(
  payload: Payload,
  userId: number,
): Promise<Map<number, LessonProgress>> {
  const rows = (await inTransaction(payload, (req) =>
    transactionSql(
      req,
      sql`SELECT "lesson_id", "opened_at", "done_at" FROM "lesson_progress"
          WHERE "learner_id" = ${userId} ORDER BY "lesson_id"`,
    ),
  )) as { lesson_id: number; opened_at: string; done_at: string | null }[];
  return new Map(
    rows.map((row) => [
      row.lesson_id,
      {
        lesson: row.lesson_id,
        openedAt: new Date(row.opened_at),
        doneAt: row.done_at === null ? null : new Date(row.done_at),
      },
    ]),
  );
}

/** Remembers where the person is. For a lesson they were just allowed to read. */
export async function recordOpening(
  payload: Payload,
  userId: number,
  lessonId: number,
  now: Date = new Date(),
): Promise<void> {
  const at = now.toISOString();
  await inTransaction(payload, async (req) => {
    await transactionSql(
      req,
      sql`INSERT INTO "lesson_progress" ("learner_id", "lesson_id", "opened_at")
          VALUES (${userId}, ${lessonId}, ${at}::timestamptz)
          ON CONFLICT ("learner_id", "lesson_id") DO UPDATE
          SET "opened_at" = GREATEST("lesson_progress"."opened_at", EXCLUDED."opened_at")`,
    );
    await countCourseStarted(req, userId, lessonId);
  });
}

/**
 * Marks a lesson as finished, or takes it back; false when the person may not read it now. The wanted state is given, never « the
 * other one »: a double click or an old tab cannot undo by accident. Finishing twice keeps the first date.
 */
export async function setLessonDone(
  payload: Payload,
  user: TypedUser,
  rawId: string,
  done: boolean,
  now: Date = new Date(),
): Promise<boolean> {
  const id = parseLessonId(rawId);
  if (id === null) {
    return false;
  }
  return inTransaction(payload, async (req) => {
    req.user = user;
    const followed = await followedCourseParts(req);
    if (followed === false) {
      return false;
    }
    const { totalDocs } = await payload.count({
      collection: "lessons",
      where: { and: [{ id: { equals: id } }, followed] },
      user,
      overrideAccess: false,
      req,
    });
    if (totalDocs === 0) {
      return false;
    }
    const at = now.toISOString();
    const doneAt = done ? at : null;
    await transactionSql(
      req,
      sql`INSERT INTO "lesson_progress" ("learner_id", "lesson_id", "opened_at", "done_at")
          VALUES (${user.id}, ${id}, ${at}::timestamptz, ${doneAt}::timestamptz)
          ON CONFLICT ("learner_id", "lesson_id") DO UPDATE
          SET "done_at" = CASE WHEN EXCLUDED."done_at" IS NULL THEN NULL
            ELSE COALESCE("lesson_progress"."done_at", EXCLUDED."done_at") END`,
    );
    if (done) {
      await countCourseProgress(req, user.id, id);
    }
    return true;
  });
}

/** Data access request. For a future super admin screen, which must check its user first. */
export const exportLessonProgress = async (
  payload: Payload,
  userId: number,
): Promise<LessonProgress[]> => [...(await readProgress(payload, userId)).values()];

/** The same for the steps of their accesses already counted (learning-events.ts). */
export const exportLearningSteps = (
  payload: Payload,
  userId: number,
): Promise<{ enrollment: number; step: string }[]> =>
  inTransaction(
    payload,
    (req) =>
      transactionSql(
        req,
        sql`SELECT "enrollment_id" AS "enrollment", "step" FROM "course_access_steps"
            JOIN "enrollments" ON "enrollments"."id" = "enrollment_id"
            WHERE "enrollments"."learner_id" = ${userId} ORDER BY "enrollment_id", "step"`,
      ) as Promise<{ enrollment: number; step: string }[]>,
  );

/**
 * Erasure request: the lessons, and the steps already counted, after which nothing more is counted for these accesses. Deleting the
 * account takes the lessons too (foreign key). Returns how many lessons went.
 */
export async function eraseLessonProgress(payload: Payload, userId: number): Promise<number> {
  const rows = await inTransaction(payload, async (req) => {
    await transactionSql(
      req,
      sql`DELETE FROM "course_access_steps" USING "enrollments"
          WHERE "enrollments"."id" = "enrollment_id" AND "enrollments"."learner_id" = ${userId}`,
    );
    return transactionSql(
      req,
      sql`DELETE FROM "lesson_progress" WHERE "learner_id" = ${userId} RETURNING 1`,
    );
  });
  return rows.length;
}

/**
 * Worker, daily: erases the progress in courses the person has not followed for PROGRESS_RETENTION_MONTHS. Until then, an access
 * given again finds it where it was. Returns how many rows went.
 */
export async function eraseOldLessonProgress(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const limit = addMonths(now, -PROGRESS_RETENTION_MONTHS).toISOString();
  const rows = await inTransaction(payload, (req) =>
    transactionSql(
      req,
      // A withdrawn access never changes again: its last change is the withdrawal.
      sql`DELETE FROM "lesson_progress" USING "lessons"
          WHERE "lessons"."id" = "lesson_progress"."lesson_id" AND NOT EXISTS (
            SELECT 1 FROM "enrollments"
            WHERE "enrollments"."learner_id" = "lesson_progress"."learner_id"
              AND "enrollments"."course_id" = "lessons"."course_id"
              AND CASE WHEN "enrollments"."status" = 'withdrawn' THEN "enrollments"."updated_at"
                ELSE COALESCE("enrollments"."ends_at", 'infinity') END > ${limit}::timestamptz)
          RETURNING 1`,
    ),
  );
  return rows.length;
}

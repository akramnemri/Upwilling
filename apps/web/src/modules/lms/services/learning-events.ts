import { sql } from "@payloadcms/db-postgres";
import type { CollectionAfterChangeHook, Payload, PayloadRequest } from "payload";

import type { Enrollment } from "../../../payload-types";
// Not through analytics/server: the enrollments' hook is part of Payload's configuration and of the worker (record-event.ts).
import { eventDay, eventRetentionLimit } from "../../analytics/definitions";
import { recordEvents } from "../../analytics/services/record-event";
import { inTransaction, transactionSql } from "../../commerce/server";
import { MAX_ERASED_PER_RUN } from "../../core/retention";
import { LMS_SITE } from "../definitions";
import {
  type AccessOutcome,
  learningEvent,
  type LearningStep,
  stepsReached,
} from "../learning/steps";

/**
 * Counts how the courses are followed (Task 9.1; DA-03, ADR-043). Each function takes the `req` of the change it counts, does
 * nothing while « Mesure d'audience » is off, and never makes that change fail (`recordEvents`).
 *
 * `course_access_steps` remembers which steps of an access were counted: its key makes each count once, whatever the tabs and the
 * retries, and an access whose opening was not counted has no later step either, so the steps of a course are about the same
 * accesses. Plain SQL on a table Payload does not know, as `lesson_progress`. It says how far a person went: nothing shows it,
 * and it goes with the access, with the person's progress, or with the events (`deleteOldLearningSteps`).
 *
 * Every event of an access carries the first day of the month it was opened in: neither the day somebody studied nor the day they
 * joined can be read from the events.
 */

type Access = { id: number; course: number; claimedAt: Date };

const idOf = (relation: number | { id: number }): number =>
  typeof relation === "object" ? relation.id : relation;

export function cohortDay(claimedAt: Date): Date {
  const day = eventDay(claimedAt);
  day.setUTCDate(1);
  return day;
}

/** Keeps the steps not counted yet for this access, and says which: in the order of a course. */
async function claimSteps(
  req: PayloadRequest,
  access: Access,
  steps: readonly LearningStep[],
): Promise<LearningStep[]> {
  if (steps.length === 0) {
    return [];
  }
  const wanted = sql.join(
    steps.map((step) => sql`(${access.id}::integer, ${step}::varchar)`),
    sql`, `,
  );
  const rows = (await transactionSql(
    req,
    sql`INSERT INTO "course_access_steps" ("enrollment_id", "step") VALUES ${wanted}
        ON CONFLICT DO NOTHING RETURNING "step"`,
  )) as { step: LearningStep }[];
  const kept = new Set(rows.map(({ step }) => step));
  return steps.filter((step) => kept.has(step));
}

/** The running access of a person to the course of a lesson, if its opening was counted. */
async function findCountedAccess(
  req: PayloadRequest,
  userId: number,
  lessonId: number,
  lock: boolean,
): Promise<Access | null> {
  const [row] = (await transactionSql(
    req,
    sql`SELECT "enrollments"."id", "enrollments"."course_id", "enrollments"."claimed_at" FROM "course_access_steps"
        JOIN "enrollments" ON "enrollments"."id" = "course_access_steps"."enrollment_id"
        JOIN "lessons" ON "lessons"."course_id" = "enrollments"."course_id"
        WHERE "course_access_steps"."step" = 'opened' AND "lessons"."id" = ${lessonId}
          AND "enrollments"."learner_id" = ${userId} AND "enrollments"."status" = 'active'
        ${lock ? sql`FOR UPDATE OF "course_access_steps"` : sql``}`,
  )) as { id: number; course_id: number; claimed_at: string }[];
  return row === undefined
    ? null
    : { id: row.id, course: row.course_id, claimedAt: new Date(row.claimed_at) };
}

const NOTHING = { events: [], day: new Date(0) };

/** A lesson was shown to somebody who may read it. */
export const countCourseStarted = (
  req: PayloadRequest,
  userId: number,
  lessonId: number,
): Promise<void> =>
  recordEvents(req, LMS_SITE, async () => {
    const access = await findCountedAccess(req, userId, lessonId, false);
    if (access === null) {
      return NOTHING;
    }
    const steps = await claimSteps(req, access, ["started"]);
    return {
      events: steps.length === 0 ? [] : [learningEvent("started", access.course)],
      day: cohortDay(access.claimedAt),
    };
  });

/**
 * A lesson was marked as finished. The lock comes first: of two tabs that finish the last two lessons together, the second one then
 * sees the work of the first. The lessons are those of the learner's page (learner-space.ts): online, in a module online.
 */
export const countCourseProgress = (
  req: PayloadRequest,
  userId: number,
  lessonId: number,
): Promise<void> =>
  recordEvents(req, LMS_SITE, async () => {
    const access = await findCountedAccess(req, userId, lessonId, true);
    if (access === null) {
      return NOTHING;
    }
    const [row] = (await transactionSql(
      req,
      sql`SELECT count(*) AS "total", count("lesson_progress"."done_at") AS "done" FROM "lessons"
          JOIN "modules" ON "modules"."id" = "lessons"."module_id" AND "modules"."_status" = 'published'
          LEFT JOIN "lesson_progress" ON "lesson_progress"."lesson_id" = "lessons"."id"
            AND "lesson_progress"."learner_id" = ${userId}
          WHERE "lessons"."course_id" = ${access.course} AND "lessons"."_status" = 'published'`,
    )) as { total: string; done: string }[];
    const reached = stepsReached({ done: Number(row?.done), total: Number(row?.total) });
    const steps = await claimSteps(req, access, reached);
    return {
      events: steps.flatMap((step) =>
        step === "ended" ? [] : [learningEvent(step, access.course)],
      ),
      day: cohortDay(access.claimedAt),
    };
  });

const countOpened = (req: PayloadRequest, access: Access): Promise<void> =>
  recordEvents(req, LMS_SITE, async () => {
    const steps = await claimSteps(req, access, ["opened"]);
    return {
      events: steps.length === 0 ? [] : [learningEvent("opened", access.course)],
      day: cohortDay(access.claimedAt),
    };
  });

const countEnded = (req: PayloadRequest, access: Access, withdrawn: boolean): Promise<void> =>
  recordEvents(req, LMS_SITE, async () => {
    const counted = (await transactionSql(
      req,
      sql`SELECT "step" FROM "course_access_steps" WHERE "enrollment_id" = ${access.id} FOR UPDATE`,
    )) as { step: LearningStep }[];
    const has = (wanted: LearningStep) => counted.some(({ step }) => step === wanted);
    if (!has("opened") || (await claimSteps(req, access, ["ended"])).length === 0) {
      return NOTHING;
    }
    const unfinished: AccessOutcome = withdrawn ? "withdrawn" : "unfinished";
    const outcome = has("completed") ? "finished" : unfinished;
    return {
      events: [{ name: "course_access_ended", properties: { course: access.course, outcome } }],
      day: cohortDay(access.claimedAt),
    };
  });

/** On the enrollments: opened by the personal link, then over at its end, at the account's deletion, or withdrawn. */
export const countAccess: CollectionAfterChangeHook<Enrollment> = async ({
  doc,
  operation,
  previousDoc,
  req,
}) => {
  if (operation !== "update" || !doc.claimedAt) {
    return doc;
  }
  const access = { id: doc.id, course: idOf(doc.course), claimedAt: new Date(doc.claimedAt) };
  if (!previousDoc.claimedAt) {
    await countOpened(req, access);
  } else if (previousDoc.status === "active" && doc.status !== "active") {
    await countEnded(req, access, doc.status === "withdrawn");
  }
  return doc;
};

/**
 * Worker, daily: forgets the steps of the accesses whose events are past their retention, and of those whose account was deleted, once
 * their end is counted (`closeEndedEnrollments`, just before). Nothing later is then counted for them. Returns how many rows went.
 */
export async function deleteOldLearningSteps(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const limit = eventRetentionLimit(now).toISOString().slice(0, 10);
  const rows = await inTransaction(payload, (req) =>
    transactionSql(
      req,
      // The month in Paris, as `cohortDay`.
      sql`DELETE FROM "course_access_steps" WHERE "enrollment_id" IN (
            SELECT "enrollments"."id" FROM "enrollments"
            WHERE (date_trunc('month', "enrollments"."claimed_at" AT TIME ZONE 'Europe/Paris') < ${limit}::date
                OR ("enrollments"."learner_id" IS NULL AND "enrollments"."status" <> 'active'))
              AND EXISTS (SELECT 1 FROM "course_access_steps" AS "kept" WHERE "kept"."enrollment_id" = "enrollments"."id")
            ORDER BY "enrollments"."id" LIMIT ${MAX_ERASED_PER_RUN})
          RETURNING 1`,
    ),
  );
  return rows.length;
}

import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { paragraphNode, richText } from "../../scripts/seed-blocks-page";
import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { getLogger } from "../../src/lib/logger";
import { eventRetentionLimit } from "../../src/modules/analytics/definitions";
import { deleteOldEvents } from "../../src/modules/analytics/services/retention";
import { hashToken, newToken } from "../../src/modules/lms/enrollments/token";
import { claimEnrollment } from "../../src/modules/lms/services/claim-enrollment";
import { closeEndedEnrollments } from "../../src/modules/lms/services/enrollment-data";
import { cohortDay, deleteOldLearningSteps } from "../../src/modules/lms/services/learning-events";
import {
  canReadLearningReport,
  findLearningReport,
} from "../../src/modules/lms/services/learning-report";
import {
  eraseLessonProgress,
  exportLearningSteps,
  recordOpening,
  setLessonDone,
} from "../../src/modules/lms/services/lesson-progress";
import config from "../../src/payload.config";
import type { Enrollment, User } from "../../src/payload-types";
import { type ActingUser, findActingUser, loadSiteIds, type Site } from "./support";

// How the courses are followed (Task 9.1, DA-03, ADR-043) against a real database: each step once, nothing about a person, a
// failure that costs nothing, and who reads what. People are synthetic.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const DAY_MS = 86_400_000;
const system = { overrideAccess: true, depth: 0 } as const;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

let payload: Payload;
let learner: ActingUser;
let manager: ActingUser;
let trainer: ActingUser;
let training = 0;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;

const execute = async (query: ReturnType<typeof sql>) =>
  (
    await (
      payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
      }
    ).drizzle.execute(query)
  ).rows;
const measure = (audienceMeasurement: boolean) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { features: { audienceMeasurement, onlineCourses: true } },
    overrideAccess: true,
  });

/** A published course of one module with this many lessons. */
async function newCourse(lessonCount: number, title = "Cours") {
  const draft = { draft: true, ...system };
  const tenant = tenantId.upwilling;
  const { id } = await payload.create({
    collection: "courses",
    data: { title, training, trainer: trainer.id, tenant },
    ...draft,
  });
  const chapter = await payload.create({
    collection: "modules",
    data: { title: "M", course: id, tenant },
    ...draft,
  });
  const lessons: number[] = [];
  for (let index = 0; index < lessonCount; index += 1) {
    const lesson = await payload.create({
      collection: "lessons",
      data: {
        title: `L${String(index)}`,
        module: chapter.id,
        content: richText([paragraphNode("Texte")]),
        tenant,
      },
      ...draft,
    });
    lessons.push(lesson.id);
  }
  await payload.update({
    collection: "courses",
    id,
    data: { _status: "published" },
    ...system,
  });
  return { id, lessons };
}
let course: Awaited<ReturnType<typeof newCourse>>;
const lesson = (index: number) => course.lessons[index] ?? 0;

/** Invited, as a manager would, with a link we know. */
async function invite(user: Pick<User, "email">, data: Partial<Enrollment> = {}) {
  const token = newToken();
  const { id } = (await payload.db.create({
    collection: "enrollments",
    data: {
      email: user.email,
      course: course.id,
      status: "invited",
      origin: "manager",
      startsAt: inDays(-1).toISOString(),
      tokenHash: hashToken(token),
      linkExpiresAt: inDays(30).toISOString(),
      tenant: tenantId.upwilling,
      ...data,
    },
  })) as Enrollment;
  return { id, token };
}
/** Opens an access by its link, as the learner does. */
async function open(user: Pick<User, "id" | "email"> = learner, data: Partial<Enrollment> = {}) {
  const { id, token } = await invite(user, data);
  expect(await claimEnrollment(payload, user, token)).toMatchObject({ ok: true });
  return id;
}
const finish = (index: number, done = true) =>
  setLessonDone(payload, learner, String(lesson(index)), done);
const change = (id: number, data: Partial<Enrollment>) =>
  payload.update({ collection: "enrollments", id, data, ...system });

const events = () => execute(sql`SELECT * FROM "analytics_events" ORDER BY "id"`);
const seen = async () =>
  (await events()).map(({ event_name, properties }) => {
    const { percent, outcome } = properties as { percent?: number; outcome?: string };
    return `${String(event_name)} ${String(percent ?? outcome ?? "")}`.trim();
  });
const ALL_STEPS = [
  "course_access_opened",
  "course_started",
  "course_progressed 25",
  "course_progressed 50",
  "course_progressed 75",
  "course_completed",
];

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  learner = await findActingUser(payload, SEED_PUBLIC.email);
  manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  trainer = await findActingUser(payload, SEED_TRAINER.email);
  const { docs } = await payload.find({
    collection: "trainings",
    where: { slug: { equals: SEED_SESSION_TRAINING } },
    ...system,
  });
  training = docs[0]?.id ?? 0;
}, 120_000);

beforeEach(async () => {
  await measure(true);
  await execute(sql`DELETE FROM "enrollments"`);
  await execute(sql`DELETE FROM "lesson_progress"`);
  await execute(sql`DELETE FROM "analytics_events"`);
  course = await newCourse(4);
});

afterAll(async () => {
  await payload.destroy();
});

describe("the steps of an access", () => {
  it("each one once, from the link to the end", async () => {
    const id = await open();
    await recordOpening(payload, learner.id, lesson(0));
    await recordOpening(payload, learner.id, lesson(1));
    expect(await seen()).toEqual(ALL_STEPS.slice(0, 2));
    for (const index of [0, 1, 2, 3]) {
      await finish(index);
    }
    expect(await seen()).toEqual(ALL_STEPS);
    // Taken back and done again, a second time, opened again.
    await finish(3, false);
    await finish(3);
    await finish(3);
    await recordOpening(payload, learner.id, lesson(3));
    expect(await seen()).toEqual(ALL_STEPS);
    await change(id, { endsAt: new Date(Date.now() - 1000).toISOString() });
    expect(await seen()).toEqual([...ALL_STEPS, "course_access_ended finished"]);
    // Extended, then over again.
    await change(id, { endsAt: inDays(5).toISOString() });
    await change(id, { status: "withdrawn" });
    expect(await seen()).toHaveLength(ALL_STEPS.length + 1);
  });

  it("says nothing about the person, the lesson, the access, the day or the month's day", async () => {
    await open();
    await finish(0);
    const rows = await events();
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        "event_name",
        "id",
        "occurred_at",
        "properties",
        "tenant_id",
      ]);
      expect((row.properties as { course: number }).course).toBe(course.id);
      expect(
        Object.keys(row.properties as object).every((key) => /^(course|percent)$/.test(key)),
      ).toBe(true);
      expect(new Date(String(row.occurred_at))).toEqual(cohortDay(new Date()));
      expect(new Date(String(row.occurred_at)).getUTCDate()).toBe(1);
    }
  });

  it("everything carries the month the access was opened in, in Paris", async () => {
    const id = await open();
    // Already 1 May in Paris.
    await execute(
      sql`UPDATE "enrollments" SET "claimed_at" = '2026-04-30T22:30:00Z' WHERE "id" = ${id}`,
    );
    await finish(0);
    const last = (await events()).at(-1);
    expect(new Date(String(last?.occurred_at)).toISOString()).toBe("2026-05-01T12:00:00.000Z");
  });

  it("two tabs, two clicks and the worker at once count nothing twice, and lose nothing", async () => {
    const { token } = await invite(learner);
    await Promise.all([1, 2, 3].map(() => claimEnrollment(payload, learner, token)));
    await Promise.all(
      [0, 1, 2, 3, 0, 1, 2, 3].flatMap((index) => [
        finish(index),
        recordOpening(payload, learner.id, lesson(index)),
      ]),
    );
    expect((await seen()).sort()).toEqual([...ALL_STEPS].sort());
    await execute(sql`UPDATE "enrollments" SET "ends_at" = now() - interval '1 minute'`);
    await Promise.all([1, 2, 3].map(() => closeEndedEnrollments(payload)));
    expect((await seen()).filter((name) => name.startsWith("course_access_ended"))).toEqual([
      "course_access_ended finished",
    ]);
  });

  it("the last two lessons finished together: the course is finished", async () => {
    await open();
    await finish(0);
    await finish(1);
    await Promise.all([finish(2), finish(3)]);
    expect((await seen()).sort()).toEqual([...ALL_STEPS].sort());
  });

  it("only the lessons online count, as on the learner's page", async () => {
    await open();
    await payload.db.updateOne({
      collection: "lessons",
      id: lesson(3),
      data: { _status: "draft" },
    });
    for (const index of [0, 1, 2]) {
      await finish(index);
    }
    expect(await seen()).toContain("course_completed");
  });

  it("an end without finishing, a withdrawal, and an account deleted", async () => {
    const other = await account("depart@example.test");
    const ended = await open();
    await change(ended, { endsAt: new Date(Date.now() - 1000).toISOString() });
    const withdrawn = await open();
    await change(withdrawn, { status: "withdrawn" });
    await open(other);
    await payload.delete({ collection: "users", id: other.id, ...system });
    // Not before its end is counted; then at once.
    expect(await deleteOldLearningSteps(payload)).toBe(0);
    await closeEndedEnrollments(payload);
    expect(await deleteOldLearningSteps(payload)).toBe(2);
    expect((await seen()).filter((name) => name.startsWith("course_access_ended"))).toEqual([
      "course_access_ended unfinished",
      "course_access_ended withdrawn",
      "course_access_ended unfinished",
    ]);
  });

  it("an invitation nobody opened counts nothing, whatever becomes of it", async () => {
    const { id } = await invite(learner);
    await change(id, { status: "withdrawn" });
    expect(await seen()).toEqual([]);
  });

  it("a second access finds the old progress: its steps are its own", async () => {
    const first = await open();
    await finish(0);
    await finish(1);
    await change(first, { status: "withdrawn" });
    await execute(sql`DELETE FROM "analytics_events"`);
    await open();
    await finish(2);
    expect(await seen()).toEqual(ALL_STEPS.slice(0, 5));
  });
});

describe("the switch, and failures", () => {
  it("off: nothing is counted nor remembered, and an access opened then is never counted", async () => {
    await measure(false);
    await open();
    await finish(0);
    expect(await seen()).toEqual([]);
    expect(await execute(sql`SELECT 1 FROM "course_access_steps"`)).toEqual([]);
    await measure(true);
    await finish(1);
    await recordOpening(payload, learner.id, lesson(2));
    expect(await seen()).toEqual([]);
  });

  it.each(["analytics_events", "course_access_steps"])(
    "without « %s », the learner notices nothing",
    async (table) => {
      const warn = vi.spyOn(getLogger(), "warn");
      const broken = sql.raw(`"${table}_broken"`);
      await execute(sql`ALTER TABLE ${sql.raw(`"${table}"`)} RENAME TO ${broken}`);
      try {
        const id = await open();
        await recordOpening(payload, learner.id, lesson(0));
        expect(await finish(0)).toBe(true);
        expect((await change(id, { status: "withdrawn" })).status).toBe("withdrawn");
      } finally {
        await execute(sql`ALTER TABLE ${broken} RENAME TO ${sql.raw(`"${table}"`)}`);
      }
      expect(await seen()).toEqual([]);
      expect(await execute(sql`SELECT 1 FROM "course_access_steps"`)).toEqual([]);
      expect(
        await execute(sql`SELECT 1 FROM "lesson_progress" WHERE "done_at" IS NOT NULL`),
      ).toHaveLength(1);
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).toContain("analytics.record");
      expect(logged).not.toContain(SEED_PUBLIC.email);
      warn.mockRestore();
    },
  );
});

describe("what is remembered", () => {
  it("goes with the person's request, and nothing is counted afterwards", async () => {
    const id = await open();
    await finish(0);
    expect(await exportLearningSteps(payload, learner.id)).toEqual(
      ["opened", "quarter", "started"].map((step) => ({ enrollment: id, step })),
    );
    await eraseLessonProgress(payload, learner.id);
    expect(await exportLearningSteps(payload, learner.id)).toEqual([]);
    await finish(1);
    expect(await seen()).toHaveLength(3);
  });

  it("goes with the events of its month, not before", async () => {
    const id = await open();
    await execute(
      sql`UPDATE "enrollments" SET "claimed_at" = '2026-05-20T10:00:00Z' WHERE "id" = ${id}`,
    );
    await finish(0);
    await execute(sql`UPDATE "analytics_events" SET "occurred_at" = '2026-05-01T12:00:00Z'`);
    const kept = new Date("2027-06-01T03:00:00Z");
    expect(eventRetentionLimit(kept).toISOString()).toBe("2026-05-01T12:00:00.000Z");
    expect([
      await deleteOldLearningSteps(payload, kept),
      await deleteOldEvents(payload, kept),
    ]).toEqual([0, 0]);
    const past = new Date("2027-06-02T03:00:00Z");
    expect([
      await deleteOldLearningSteps(payload, past),
      await deleteOldEvents(payload, past),
    ]).toEqual([3, 3]);
    expect(await deleteOldLearningSteps(payload, past)).toBe(0);
    await finish(1);
    expect(await seen()).toEqual([]);
  });
});

async function account(email: string, data: Record<string, unknown> = {}): Promise<ActingUser> {
  await payload.create({
    collection: "users",
    data: { email, password: "synthetic-password-1", _verified: true, ...data },
    ...system,
  });
  return findActingUser(payload, email);
}

describe("the screen", () => {
  it("nothing but the title below ten people; then shares, never an exact number", async () => {
    const addPeople = async (count: number, from: number) => {
      for (let index = from; index < from + count; index += 1) {
        const id = Number(
          (
            await execute(
              sql`INSERT INTO "users" ("email", "_verified") VALUES (${`suivi-${String(index)}@example.test`}, true) RETURNING "id"`,
            )
          )[0]?.id,
        );
        await open({ id, email: `suivi-${String(index)}@example.test` });
        if (index % 2 === 0) {
          await recordOpening(payload, id, lesson(0));
        }
      }
    };
    await addPeople(9, 0);
    expect(await findLearningReport(payload)).toEqual({ courses: [], tooSmall: ["Cours"] });
    await addPeople(1, 9);
    expect(await findLearningReport(payload)).toEqual({
      courses: [
        {
          courseId: course.id,
          title: "Cours",
          people: 10,
          steps: { started: 50, quarter: 10, half: 10, threeQuarters: 10, completed: 10 },
          stopsBefore: "started",
          endedUnfinished: 10,
          withdrawn: 10,
        },
      ],
      tooSmall: [],
    });
    // Older months are gone from the figures, even when the worker has not run.
    expect(await findLearningReport(payload, inDays(430))).toEqual({ courses: [], tooSmall: [] });
  });

  it("for super admins and the academy's managers only; not the trainers", async () => {
    const admin = await findActingUser(payload, SEED_ADMIN.email);
    const staff = (email: string, at: Site, role: "manager" | "editor") =>
      account(email, { roles: ["staff"], tenants: [{ tenant: tenantId[at], role }] });
    const academyManager = await staff("resp.suivi@example.test", "upwilling", "manager");
    expect(await canReadLearningReport(admin)).toBe(true);
    expect(await canReadLearningReport(academyManager)).toBe(true);
    for (const user of [
      await staff("redac.suivi@example.test", "upwilling", "editor"),
      await staff("asso.suivi@example.test", "careerboost", "manager"),
      trainer,
      learner,
      null,
    ]) {
      expect(await canReadLearningReport(user), user?.email ?? "visitor").toBe(false);
    }
  });

  it("the list of events and the API hide these, super admins included", async () => {
    await open();
    await execute(
      sql`INSERT INTO "analytics_events" ("tenant_id", "event_name", "occurred_at") VALUES (${tenantId.upwilling}, 'contact_message_received', now())`,
    );
    const hidden = Number((await events())[0]?.id);
    const admin = await findActingUser(payload, SEED_ADMIN.email);
    for (const user of [admin, manager]) {
      const as = { collection: "analytics-events", user, overrideAccess: false } as const;
      const { docs } = await payload.find(as);
      expect(docs.map(({ eventName }) => eventName)).toEqual(["contact_message_received"]);
      const asked = { eventName: { equals: "course_access_opened" } } as const;
      expect((await payload.count({ ...as, where: asked })).totalDocs).toBe(0);
      await expect(payload.findByID({ ...as, id: hidden })).rejects.toMatchObject({ status: 404 });
    }
  });
});

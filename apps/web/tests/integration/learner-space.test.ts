import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { paragraphNode, richText } from "../../scripts/seed-blocks-page";
import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { lessonBlock, syntheticPng } from "../../scripts/seed-courses";
import {
  SEED_ADMIN,
  SEED_OTHER_TRAINER,
  SEED_PUBLIC,
  SEED_STAFF,
  SEED_STAFF_PASSWORD,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import { pdfFile } from "../../scripts/seed-documents";
import {
  findCourseMaterials,
  findFollowedCourse,
  findLessonPage,
  findMyCourses,
} from "../../src/modules/lms/services/learner-space";
import {
  eraseLessonProgress,
  eraseOldLessonProgress,
  exportLessonProgress,
  recordOpening,
  setLessonDone,
} from "../../src/modules/lms/services/lesson-progress";
import config from "../../src/payload.config";
import type { Enrollment } from "../../src/payload-types";
import { type ActingUser, findActingUser, loadSiteIds, type Site } from "./support";

// The learner space (Task 8.3, AC-04): what is listed, the progress, and who may write it.
const request = vi.hoisted(() => ({ host: "" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host })),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  refresh,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
const { setLessonDoneAction } = await import("../../src/modules/lms/server/actions");

const DAY = 24 * 3_600_000;
const system = { overrideAccess: true, depth: 0 } as const;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
let learner: ActingUser;
let otherLearner: ActingUser;
let manager: ActingUser;
let trainer: ActingUser;
let training = 0;

const setSwitch = (onlineCourses: boolean) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { features: { onlineCourses } },
    overrideAccess: true,
  });
const publish = (course: number) =>
  payload.update({ collection: "courses", id: course, data: { _status: "published" }, ...system });
const newModule = async (course: number, title: string, position?: number) =>
  (
    await payload.create({
      collection: "modules",
      data: {
        title,
        course,
        tenant: tenantId.upwilling,
        ...(position === undefined ? {} : { position }),
      },
      draft: true,
      ...system,
    })
  ).id;
const newLesson = async (module: number, title: string, data: Record<string, unknown> = {}) =>
  (
    await payload.create({
      collection: "lessons",
      data: {
        title,
        module,
        content: richText([paragraphNode(title)]),
        tenant: tenantId.upwilling,
        ...data,
      },
      draft: true,
      ...system,
    })
  ).id;
const change = (lesson: number, data: Record<string, unknown>) =>
  payload.update({ collection: "lessons", id: lesson, data, draft: true, ...system });

/** A published course: module M1 (A, B), module M2 (C). */
async function newCourse(title: string) {
  const { id } = await payload.create({
    collection: "courses",
    data: { title, training, trainer: trainer.id, tenant: tenantId.upwilling },
    draft: true,
    ...system,
  });
  const m1 = await newModule(id, "M1");
  const m2 = await newModule(id, "M2");
  const a = await newLesson(m1, "A");
  const b = await newLesson(m1, "B");
  const c = await newLesson(m2, "C");
  await publish(id);
  return { id, m1, m2, a, b, c };
}
type TestCourse = Awaited<ReturnType<typeof newCourse>>;

/** An access as if the person had opened it; dates and state may then be anything. */
const follow = async (
  course: number,
  data: Partial<Enrollment> = {},
  user = learner,
): Promise<number> =>
  (
    (await payload.db.create({
      collection: "enrollments",
      data: {
        email: user.email,
        course,
        learner: user.id,
        status: "active",
        origin: "manager",
        startsAt: inDays(-1).toISOString(),
        claimedAt: inDays(-1).toISOString(),
        tenant: tenantId.upwilling,
        ...data,
      },
    })) as Enrollment
  ).id;

const view = async (course: number, user = learner) => {
  const found = await findFollowedCourse(payload, user, String(course));
  return found === null
    ? null
    : {
        outline: found.modules.map(
          ({ title, lessons }) =>
            `${title}: ${lessons.map((lesson) => lesson.title + (lesson.done ? "✓" : "")).join(" ")}`,
        ),
        percent: found.progress.percent,
        finished: found.progress.finished,
        resume: found.resume?.lesson.title,
      };
};
const finish = (lesson: number, done = true, user = learner) =>
  setLessonDone(payload, user, String(lesson), done);
const rows = (user = learner) => exportLessonProgress(payload, user.id);

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  learner = await findActingUser(payload, SEED_PUBLIC.email);
  otherLearner = await findActingUser(payload, SEED_OTHER_TRAINER.email);
  manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  trainer = await findActingUser(payload, SEED_TRAINER.email);
  const { docs } = await payload.find({
    collection: "trainings",
    where: { slug: { equals: SEED_SESSION_TRAINING } },
    ...system,
  });
  training = docs[0]?.id ?? 0;
}, 120_000);

let course: TestCourse;
beforeEach(async () => {
  request.host = "upwilling.localhost:3000";
  acting.user = learner;
  refresh.mockClear();
  await setSwitch(true);
  await payload.db.deleteMany({ collection: "enrollments", where: { id: { exists: true } } });
  const { drizzle } = payload.db as unknown as {
    drizzle: { execute: (query: unknown) => Promise<unknown> };
  };
  await drizzle.execute(sql`DELETE FROM "lesson_progress"`);
  await drizzle.execute(sql`DELETE FROM "rate_limits"`);
  course = await newCourse("Cours");
});

afterAll(async () => {
  await payload.destroy();
});

describe("progress", () => {
  it("starts at the first lesson, follows the person, and ends", async () => {
    await follow(course.id);
    expect(await view(course.id)).toEqual({
      outline: ["M1: A B", "M2: C"],
      percent: 0,
      finished: false,
      resume: "A",
    });
    await recordOpening(payload, learner.id, course.b);
    expect((await view(course.id))?.resume).toBe("B");
    await finish(course.b);
    expect(await view(course.id)).toMatchObject({ outline: ["M1: A B✓", "M2: C"], resume: "C" });
    await finish(course.a);
    await finish(course.c);
    expect(await view(course.id)).toMatchObject({ percent: 100, finished: true, resume: "A" });
    await finish(course.c, false);
    expect(await view(course.id)).toMatchObject({ percent: 66, finished: false, resume: "C" });
  });

  it("stays right when lessons are added, moved, held back, renamed or removed", async () => {
    await follow(course.id);
    await finish(course.a);
    await finish(course.b);

    // Being prepared: nothing changes until the course is published again.
    const added = await newLesson(course.m2, "D", { position: 0 });
    await change(course.a, { module: course.m2, title: "A2", position: 9 });
    expect(await view(course.id)).toMatchObject({ outline: ["M1: A✓ B✓", "M2: C"], percent: 66 });
    await publish(course.id);
    expect(await view(course.id)).toMatchObject({
      outline: ["M1: B✓", "M2: D C A2✓"],
      percent: 50,
    });

    // Held back after being online: it stays online, and keeps counting.
    await change(added, { heldBack: true });
    await publish(course.id);
    expect((await view(course.id))?.percent).toBe(50);

    // Taken offline, then back: the progress was kept.
    const online = (lesson: number, _status: "draft" | "published") =>
      payload.db.updateOne({ collection: "lessons", id: lesson, data: { _status } });
    await online(course.b, "draft");
    expect(await view(course.id)).toMatchObject({ outline: ["M2: D C A2✓"], percent: 33 });
    await online(course.b, "published");
    expect((await view(course.id))?.percent).toBe(50);

    await payload.delete({ collection: "lessons", id: course.b, ...system });
    expect(await view(course.id)).toMatchObject({ outline: ["M2: D C A2✓"], percent: 33 });
    expect((await rows()).map(({ lesson }) => lesson)).toEqual([course.a]);
  });

  it("a finished course gets a new lesson: no longer finished, resumes there", async () => {
    await follow(course.id);
    for (const lesson of [course.a, course.b, course.c]) {
      await finish(lesson);
    }
    await newLesson(course.m2, "Nouvelle");
    await publish(course.id);
    expect(await view(course.id)).toMatchObject({
      percent: 75,
      finished: false,
      resume: "Nouvelle",
    });
  });

  it("two tabs at once: one row each, nothing lost, the first date kept", async () => {
    await follow(course.id);
    const lessons = [course.a, course.b, course.c];
    await Promise.all(
      Array.from({ length: 12 }, (_, index) => lessons[index % 3] ?? 0).flatMap((lesson) => [
        finish(lesson),
        recordOpening(payload, learner.id, lesson),
      ]),
    );
    const saved = await rows();
    expect(saved.map(({ lesson, doneAt }) => [lesson, doneAt !== null])).toEqual(
      lessons.map((lesson) => [lesson, true]),
    );
    await setLessonDone(payload, learner, String(course.a), true, inDays(2));
    expect((await rows())[0]?.doneAt).toEqual(saved[0]?.doneAt);
    // A slow page that arrives last does not move the person back.
    await recordOpening(payload, learner.id, course.a, inDays(-5));
    expect((await rows())[0]?.openedAt).toEqual(saved[0]?.openedAt);
  });

  it("finishing and undoing at once leaves one of the two, never something else", async () => {
    await follow(course.id);
    await Promise.all([finish(course.a), finish(course.a, false), finish(course.a)]);
    expect(await rows()).toHaveLength(1);
    await finish(course.a, false);
    expect((await rows())[0]?.doneAt).toBeNull();
  });
});

describe("who", () => {
  it("each account has its own progress", async () => {
    await follow(course.id);
    await follow(course.id, {}, otherLearner);
    await finish(course.a);
    expect((await view(course.id))?.percent).toBe(33);
    expect((await view(course.id, otherLearner))?.percent).toBe(0);
  });

  it("without an access: no page and no progress, for staff and the course's trainer too", async () => {
    await follow(course.id);
    for (const user of [otherLearner, manager, trainer]) {
      expect(await view(course.id, user), user.email).toBeNull();
      expect(await findLessonPage(payload, user, String(course.a)), user.email).toBeNull();
      expect(await finish(course.a, true, user), user.email).toBe(false);
      expect(await rows(user), user.email).toEqual([]);
      expect(await findMyCourses(payload, user), user.email).toEqual([]);
    }
  });

  it.each<[string, () => Partial<Enrollment>]>([
    ["coming", () => ({ startsAt: inDays(1).toISOString() })],
    ["past its end", () => ({ endsAt: new Date(Date.now() - 1000).toISOString() })],
    ["ended", () => ({ status: "ended" })],
    ["withdrawn", () => ({ status: "withdrawn" })],
  ])("an access %s gives neither the pages nor the progress", async (_name, data) => {
    await follow(course.id, data());
    expect(await view(course.id)).toBeNull();
    expect(await findLessonPage(payload, learner, String(course.a))).toBeNull();
    expect(await finish(course.a)).toBe(false);
  });

  it("closed courses, unpublished course, lesson of another course, forged number: nothing", async () => {
    await follow(course.id);
    const other = await newCourse("Autre");
    const hidden = await newLesson(course.m1, "Retenue", { heldBack: true });
    await publish(course.id);
    for (const lesson of [String(other.a), String(hidden), "0", "999999", "1 or 1=1", ""]) {
      expect(await setLessonDone(payload, learner, lesson, true), lesson).toBe(false);
      expect(await findLessonPage(payload, learner, lesson), lesson).toBeNull();
    }
    await setSwitch(false);
    expect(await finish(course.a)).toBe(false);
    expect(await findMyCourses(payload, learner)).toBeNull();
    await setSwitch(true);
    await payload.update({
      collection: "courses",
      id: course.id,
      data: { _status: "draft" },
      ...system,
    });
    expect(await finish(course.a)).toBe(false);
    expect(await rows()).toEqual([]);
  });
});

describe("« Mes formations »", () => {
  it("says for each course whether it is open, coming, over, withdrawn or offline", async () => {
    const titles = ["À venir", "Fini", "Hors ligne", "Retiré"];
    const [coming, over, offline, withdrawn] = await Promise.all(titles.map(newCourse));
    await follow(course.id, { endsAt: inDays(5).toISOString() });
    await follow(coming?.id ?? 0, { startsAt: inDays(2).toISOString() });
    await follow(over?.id ?? 0, { endsAt: new Date(Date.now() - 1000).toISOString() });
    await follow(offline?.id ?? 0);
    await follow(withdrawn?.id ?? 0, { status: "withdrawn" });
    await payload.update({
      collection: "courses",
      id: offline?.id ?? 0,
      data: { _status: "draft" },
      ...system,
    });
    await finish(course.a);
    const listed = (await findMyCourses(payload, learner)) ?? [];
    expect(
      Object.fromEntries(
        listed.map(({ title, state, progress }) => [title, [state, progress?.percent]]),
      ),
    ).toEqual({
      Cours: ["open", 33],
      "À venir": ["upcoming", undefined],
      Fini: ["over", undefined],
      "Hors ligne": ["unavailable", undefined],
      Retiré: ["withdrawn", undefined],
    });
  });

  it("shows a course once, by its running access, with the progress of the first one", async () => {
    await follow(course.id);
    await finish(course.a);
    await payload.db.deleteMany({ collection: "enrollments", where: { id: { exists: true } } });
    const endsAt = inDays(9);
    await follow(course.id, { endsAt: endsAt.toISOString() });
    await follow(course.id, { status: "withdrawn" });
    expect(await findMyCourses(payload, learner)).toMatchObject([
      { id: course.id, state: "open", endsAt, progress: { done: 1 } },
    ]);
  });
});

describe("a lesson and the files", () => {
  it("knows its neighbours, across modules", async () => {
    await follow(course.id);
    const place = async (lesson: number) => {
      const found = (await findLessonPage(payload, learner, String(lesson)))?.place;
      return [found?.number, found?.previous?.title, found?.next?.title];
    };
    expect(await place(course.a)).toEqual([1, undefined, "B"]);
    expect(await place(course.b)).toEqual([2, "A", "C"]);
    expect(await place(course.c)).toEqual([3, "B", undefined]);
  });

  it("gathers the downloads of the lessons online, once each, without images or drafts", async () => {
    const newFile = async (name: string) =>
      (
        await payload.create({
          collection: "course-files",
          data: { course: course.id, tenant: tenantId.upwilling },
          file: pdfFile(`${name}-${String(course.id)}.pdf`),
          ...system,
        })
      ).id;
    const [shared, second, hidden] = [
      await newFile("commun"),
      await newFile("second"),
      await newFile("cache"),
    ];
    const using = (...files: [number, string][]) => ({
      content: richText(files.map(([file, label]) => lessonBlock("resource", { file, label }))),
    });
    const image = await payload.create({
      collection: "course-files",
      data: { course: course.id, tenant: tenantId.upwilling },
      file: await syntheticPng(`schema-${String(course.id)}.png`),
      ...system,
    });
    await change(course.a, using([shared, "Fiche"]));
    await change(course.b, {
      content: richText([lessonBlock("figure", { file: image.id, alt: "Schéma" })]),
    });
    await change(course.c, using([second, "Seconde fiche"], [shared, "Encore la fiche"]));
    await newLesson(course.m1, "Retenue", { heldBack: true, ...using([hidden, "Secret"]) });
    await publish(course.id);
    await follow(course.id);
    const found = await findFollowedCourse(payload, learner, String(course.id));
    const materials = found === null ? [] : await findCourseMaterials(payload, learner, found);
    expect(materials.map(({ id, label, lesson }) => [id, label, lesson.title])).toEqual([
      [shared, "Fiche", "A"],
      [second, "Seconde fiche", "C"],
    ]);
    expect(materials[0]?.size).toBeGreaterThan(0);
  });
});

describe("the form", () => {
  const send = (lesson: number | string, done: string) => {
    const data = new FormData();
    data.set("lesson", String(lesson));
    data.set("done", done);
    return setLessonDoneAction({ status: "idle" }, data);
  };

  it("saves, refreshes the page, and explains each refusal", async () => {
    expect(await send(course.a, "1")).toHaveProperty(
      "message",
      expect.stringMatching(/n’est plus accessible/),
    );
    expect(refresh).not.toHaveBeenCalled();
    await follow(course.id);
    expect(await send(course.a, "1")).toEqual({ status: "idle" });
    expect(refresh).toHaveBeenCalledOnce();
    expect(await send(course.a, "peut-être")).toHaveProperty("status", "error");
    expect((await rows())[0]?.doneAt).not.toBeNull();
    acting.user = null;
    expect(await send(course.a, "0")).toHaveProperty(
      "message",
      expect.stringMatching(/session a pris fin/),
    );
    request.host = "careerboost.localhost:3000";
    await expect(send(course.a, "0")).rejects.toThrow("NOT_FOUND");
  });

  it("is limited for each account", async () => {
    await follow(course.id);
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await send("x", "1");
    }
    expect(await send(course.a, "1")).toHaveProperty(
      "message",
      expect.stringMatching(/Trop de tentatives/),
    );
  });
});

describe("personal data", () => {
  it("exports and erases one person's progress; deleting the account erases it too", async () => {
    await follow(course.id);
    await follow(course.id, {}, otherLearner);
    await finish(course.a);
    await finish(course.a, true, otherLearner);
    expect(await rows()).toMatchObject([{ lesson: course.a }]);
    expect(await eraseLessonProgress(payload, learner.id)).toBe(1);
    expect(await rows()).toEqual([]);
    expect(await rows(otherLearner)).toHaveLength(1);

    const email = "depart@example.test";
    await payload.create({
      collection: "users",
      data: { email, password: SEED_STAFF_PASSWORD, _verified: true },
      disableVerificationEmail: true,
      ...system,
    });
    const leaving = await findActingUser(payload, email);
    await follow(course.id, {}, leaving);
    await finish(course.a, true, leaving);
    await payload.delete({
      collection: "users",
      id: leaving.id,
      user: await findActingUser(payload, SEED_ADMIN.email),
      overrideAccess: false,
    });
    expect(await rows(leaving)).toEqual([]);
  });

  it("keeps the progress twelve months after the last access, and as long as one runs", async () => {
    const ended = await newCourse("Fini");
    const taken = await newCourse("Retiré");
    await follow(course.id);
    await follow(ended.id, { endsAt: inDays(1).toISOString() });
    const withdrawn = await follow(taken.id);
    for (const lesson of [course.a, ended.a, taken.a]) {
      expect(await finish(lesson)).toBe(true);
    }
    await payload.db.updateOne({
      collection: "enrollments",
      id: withdrawn,
      data: { status: "withdrawn" },
    });
    expect(await eraseOldLessonProgress(payload)).toBe(0);
    expect(await eraseOldLessonProgress(payload, inDays(364))).toBe(0);
    expect(await eraseOldLessonProgress(payload, inDays(370))).toBe(2);
    expect((await rows()).map(({ lesson }) => lesson)).toEqual([course.a]);
  });
});

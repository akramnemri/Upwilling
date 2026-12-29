import { REST_POST } from "@payloadcms/next/routes";
import { createLocalReq, getPayload, restoreVersionOperation, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { paragraphNode, richText } from "../../scripts/seed-blocks-page";
import { lessonBlock, SEED_COURSES } from "../../scripts/seed-courses";
import {
  SEED_ADMIN,
  SEED_OTHER_TRAINER,
  SEED_PUBLIC,
  SEED_STAFF,
  SEED_STAFF_PASSWORD,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import { TRAINER_IN_TEAM_MESSAGE } from "../../src/modules/core/accounts/trainers";
import { RESTORE_AS_DRAFT_MESSAGE } from "../../src/modules/lms/draft-saves";
import { NOT_YOUR_COURSE_MESSAGE } from "../../src/modules/lms/hooks";
import type { CourseGap, ReviewKind } from "../../src/modules/lms/review/definitions";
import { REVIEW_MESSAGES } from "../../src/modules/lms/review/hooks";
import { readCourseGaps } from "../../src/modules/lms/review/completeness";
import { findCoursesAtWork } from "../../src/modules/lms/services/courses-at-work";
import config from "../../src/payload.config";
import { findActingUser, loadSiteIds, type ActingUser, type Site } from "./support";

// Trainer workflow (Task 8.4, AC-18 to AC-21): accounts, submission, review comments, publication by the academy only, and what
// happens when these cross. Every acting call passes the user and overrideAccess false, as the app does.
type Who =
  "admin" | "manager" | "editor" | "trainer" | "otherTrainer" | "associationManager" | "learner";

let payload: Payload;
let training: number;
const tenantId = {} as Record<Site, number>;
const who = {} as Record<Who, ActingUser>;

const as = (name: Who) => ({ user: who[name], overrideAccess: false, depth: 0 }) as const;
const system = { overrideAccess: true, depth: 0 } as const;

const PASSWORD = "tests-only-password-1";
async function account(email: string, data: object): Promise<ActingUser> {
  await payload.create({
    collection: "users",
    data: { email, password: PASSWORD, _verified: true, ...data },
    ...system,
  });
  return findActingUser(payload, email);
}

/** A course of the trainer, never submitted, with one module and one lesson. */
async function newCourse(title: string, trainer: ActingUser | null = who.trainer) {
  const tenant = tenantId.upwilling;
  const course = await payload.create({
    collection: "courses",
    data: { title, training, trainer: trainer?.id ?? null, tenant },
    draft: true,
    ...system,
  });
  const part = await payload.create({
    collection: "modules",
    data: { title: "Module", course: course.id, tenant },
    draft: true,
    ...system,
  });
  const lesson = await payload.create({
    collection: "lessons",
    data: { title: "Version 1", module: part.id, content: richText([paragraphNode("x")]), tenant },
    draft: true,
    ...system,
  });
  return { course: course.id, module: part.id, lesson: lesson.id };
}

/** As the panel does: a course, a kind, maybe a message and a lesson. */
const review = (course: number, kind: ReviewKind, name: Who, data: object = {}) =>
  payload.create({
    collection: "course-reviews",
    data: { course, kind, ...data } as never,
    ...as(name),
  });
const askChanges = (course: number) =>
  review(course, "changesRequested", "manager", { message: "Ajoutez un schéma." });

const read = (course: number, name: Who = "manager") =>
  payload.findByID({ collection: "courses", id: course, draft: true, ...as(name) });
const stateOf = async (course: number) => (await read(course)).reviewState;

/** From a screen opened at `round`; by default, now. */
async function publish(course: number, round?: number | null, name: Who = "manager") {
  const reviewRound = round === undefined ? ((await read(course)).reviewRound ?? null) : round;
  return payload.update({
    collection: "courses",
    id: course,
    data: { _status: "published", reviewRound },
    ...as(name),
  });
}

const saveLesson = (lesson: number, title: string, name: Who = "trainer") =>
  payload.update({ collection: "lessons", id: lesson, data: { title }, draft: true, ...as(name) });
const liveLesson = (id: number) => payload.findByID({ collection: "lessons", id, ...system });

const stepsOf = async (course: number) =>
  (
    await payload.find({
      collection: "course-reviews",
      where: { course: { equals: course } },
      sort: "id",
      pagination: false,
      ...system,
    })
  ).docs.map(({ kind }) => kind);

const reviewJobs = async () =>
  (
    await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "courseReviewEmail" } },
      pagination: false,
      ...system,
    })
  ).docs.map(({ input }) => input as { reviewId: number; recipientId: number; url: string });
const emptyQueue = () => payload.delete({ collection: "payload-jobs", where: {}, ...system });

/** Runs the worker's pass; returns who received what. */
async function sentEmails() {
  const send = vi.spyOn(payload, "sendEmail").mockResolvedValue(undefined);
  await payload.jobs.run({ limit: 50 });
  await payload.jobs.run({ limit: 50 });
  const messages = send.mock.calls.map(
    ([message]) => message as { to: string; subject: string; text: string },
  );
  send.mockRestore();
  return messages;
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, {} as Record<Site, number>);
  who.admin = await findActingUser(payload, SEED_ADMIN.email);
  who.manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  who.trainer = await findActingUser(payload, SEED_TRAINER.email);
  who.otherTrainer = await findActingUser(payload, SEED_OTHER_TRAINER.email);
  who.learner = await findActingUser(payload, SEED_PUBLIC.email);
  who.editor = await account("redaction.academie@example.test", {
    roles: ["staff"],
    tenants: [{ tenant: tenantId.upwilling, role: "editor" }],
  });
  who.associationManager = await account("responsable.asso@example.test", {
    roles: ["staff"],
    tenants: [{ tenant: tenantId.careerboost, role: "manager" }],
  });
  const { docs } = await payload.find({
    collection: "courses",
    where: { title: { equals: SEED_COURSES.published.title } },
    ...system,
  });
  training = docs[0]?.training as number;
}, 120_000);

beforeEach(emptyQueue);

afterAll(async () => {
  await payload.destroy();
});

describe("a trainer's account", () => {
  const create = (name: Who, email: string, data: object = {}) =>
    payload.create({
      collection: "users",
      data: { email, password: PASSWORD, name: "Personne Exemple", ...data },
      ...as(name),
    });
  const rights = async (email: string) => {
    const { roles, tenants, _verified } = await findActingUser(payload, email);
    return { roles, sites: tenants?.map(({ tenant, role }) => [tenant, role]), _verified };
  };

  it("made by an academy manager is a trainer of the academy, whatever roles and sites were sent", async () => {
    const email = "nouveau.formateur@example.test";
    await create("manager", email, {
      roles: ["superAdmin", "staff"],
      tenants: [{ tenant: tenantId.careerboost, role: "manager" }],
    });
    expect(await rights(email)).toEqual({
      roles: ["trainer"],
      sites: [[tenantId.upwilling, "editor"]],
      _verified: true,
    });
    const [message, ...others] = await sentEmails();
    expect(others).toEqual([]);
    expect(message?.to).toBe(email);
    expect(message?.text).toContain("http://admin.localhost:3000/admin/forgot");
    expect(message?.text).not.toContain(PASSWORD);

    // Ready to work: no site to add by hand.
    const user = await findActingUser(payload, email);
    const course = await payload.create({
      collection: "courses",
      data: { title: "Premier cours" } as never,
      user,
      overrideAccess: false,
      depth: 0,
    });
    expect(course.trainer).toBe(user.id);
  });

  it("made by a super admin gets the academy too, when added and when the role comes later", async () => {
    const email = "formatrice.ajoutee@example.test";
    await create("admin", email, { roles: ["trainer"] });
    expect((await rights(email)).sites).toEqual([[tenantId.upwilling, "editor"]]);

    const later = "compte.public@example.test";
    await create("admin", later);
    const { id } = await findActingUser(payload, later);
    expect((await rights(later)).sites).toEqual([]);
    await payload.update({
      collection: "users",
      id,
      data: { roles: ["trainer"] },
      ...as("admin"),
    });
    expect((await rights(later)).sites).toEqual([[tenantId.upwilling, "editor"]]);
  });

  it("of a team member never opens the academy's pages by surprise", async () => {
    await expect(
      payload.update({
        collection: "users",
        id: who.associationManager.id,
        data: { roles: ["staff", "trainer"] },
        ...as("admin"),
      }),
    ).rejects.toThrow(TRAINER_IN_TEAM_MESSAGE);
  });

  it("is created by nobody else", async () => {
    for (const name of ["editor", "trainer", "associationManager", "learner"] as const) {
      await expect(create(name, `intrus.${name}@example.test`), name).rejects.toMatchObject({
        status: 403,
      });
    }
  });

  it("is read by the academy's managers, who change neither it nor their own rights", async () => {
    // A trainer with a session open.
    await payload.login({
      collection: "users",
      data: { email: SEED_TRAINER.email, password: SEED_STAFF_PASSWORD },
    });
    const { docs } = await payload.find({
      collection: "users",
      pagination: false,
      ...as("manager"),
    });
    const ids = docs.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining([who.manager.id, who.trainer.id]));
    for (const hidden of ["admin", "editor", "associationManager", "learner"] as const) {
      expect(ids, hidden).not.toContain(who[hidden].id);
    }
    const seen = docs.find(({ id }) => id === who.trainer.id);
    for (const secret of ["hash", "salt", "resetPasswordToken"]) {
      expect(seen).not.toHaveProperty(secret);
    }
    expect(seen?.sessions ?? []).toEqual([]);
    const change = (id: number, data: object) =>
      payload.update({ collection: "users", id, data, ...as("manager") });
    await expect(change(who.trainer.id, { name: "Changé" })).rejects.toThrow();
    await expect(change(who.trainer.id, { password: PASSWORD })).rejects.toThrow();
    await expect(
      payload.delete({ collection: "users", id: who.trainer.id, ...as("manager") }),
    ).rejects.toThrow();
    const own = await change(who.manager.id, { roles: ["superAdmin"], tenants: [] });
    expect(own.roles).toEqual(["staff"]);
    expect(own.tenants).toHaveLength(1);
  });

  it("is read by no other member of the team", async () => {
    for (const name of ["editor", "associationManager", "trainer"] as const) {
      const { docs } = await payload.find({ collection: "users", ...as(name) });
      expect(
        docs.map(({ id }) => id),
        name,
      ).toEqual([who[name].id]);
    }
  });
});

describe("from the draft to the publication", () => {
  it("goes through every state, and only the submitted version goes online", async () => {
    const { course, lesson } = await newCourse("Parcours complet");
    expect(await stateOf(course)).toBe("draft");
    await review(course, "submitted", "trainer");
    expect(await stateOf(course)).toBe("submitted");
    await askChanges(course);
    expect(await stateOf(course)).toBe("changesRequested");
    await saveLesson(lesson, "Version 2");
    expect(await stateOf(course)).toBe("changesRequested");
    await review(course, "submitted", "trainer");
    // The answer refreshes the screen: a second click publishes again without a reload.
    const { reviewState, reviewRound } = await publish(course);
    expect(reviewState).toBe("published");
    expect((await liveLesson(lesson)).title).toBe("Version 2");
    await publish(course, reviewRound);

    // The next change of the trainer is a draft: nobody publishes it before it is submitted.
    await saveLesson(lesson, "Version 3");
    expect(await stateOf(course)).toBe("draft");
    await expect(publish(course)).rejects.toThrow(REVIEW_MESSAGES.notSubmitted);
    expect((await liveLesson(lesson)).title).toBe("Version 2");
    expect(await stepsOf(course)).toEqual([
      "submitted",
      "changesRequested",
      "submitted",
      "published",
      "published",
      "resumed",
    ]);
  });

  it("the academy corrects a course online without a review, and a course without a trainer needs none", async () => {
    const { course, lesson } = await newCourse("Corrections");
    await review(course, "submitted", "manager");
    await saveLesson(lesson, "Relue et corrigée", "manager");
    await publish(course);
    await saveLesson(lesson, "Corrigée en ligne", "manager");
    expect(await stateOf(course)).toBe("published");
    await publish(course);
    expect((await liveLesson(lesson)).title).toBe("Corrigée en ligne");

    const alone = await newCourse("Sans formateur", null);
    await expect(review(alone.course, "submitted", "manager")).rejects.toThrow(
      REVIEW_MESSAGES.noTrainer,
    );
    await publish(alone.course);
    expect(await stateOf(alone.course)).toBe("published");
  });

  it("a course taken offline is a draft again", async () => {
    const { course } = await newCourse("Dépublié");
    await review(course, "submitted", "trainer");
    await publish(course);
    await payload.update({
      collection: "courses",
      id: course,
      data: { _status: "draft" },
      ...as("manager"),
    });
    expect(await stateOf(course)).toBe("draft");
    await review(course, "submitted", "trainer");
  });

  it("a trainer takes no step that belongs to the academy, by any request", async () => {
    const { course } = await newCourse("Sans passe-droit");
    await review(course, "submitted", "trainer");
    for (const kind of ["changesRequested", "published"] as const) {
      await expect(review(course, kind, "trainer", { message: "x" }), kind).rejects.toMatchObject({
        status: 403,
      });
    }
    // Not even a manager writes « Publié » by hand: the publication does.
    await expect(review(course, "published", "manager")).rejects.toMatchObject({ status: 403 });
    const { reviewRound } = await read(course);
    for (const draft of [false, true]) {
      await expect(
        payload.update({
          collection: "courses",
          id: course,
          data: {
            _status: "published",
            reviewRound: reviewRound ?? null,
            reviewState: "published",
          },
          draft,
          ...as("trainer"),
        }),
      ).rejects.toThrow();
    }
    expect(await stateOf(course)).toBe("submitted");
  });

  it("restoring an old version never publishes, whoever asks", async () => {
    const { course } = await newCourse("À restaurer");
    await review(course, "submitted", "trainer");
    await publish(course);
    const { docs } = await payload.findVersions({
      collection: "courses",
      where: { parent: { equals: course } },
      sort: "createdAt",
      ...as("manager"),
    });
    const id = String(docs[0]?.id);
    for (const name of ["manager", "admin", "trainer"] as const) {
      await expect(
        payload.restoreVersion({ collection: "courses", id, ...as(name) }),
        name,
      ).rejects.toThrow(RESTORE_AS_DRAFT_MESSAGE);
    }
    // Restored by the trainer as a draft: a change like any other.
    await restoreVersionOperation({
      collection: payload.collections.courses,
      id,
      draft: true,
      overrideAccess: false,
      req: await createLocalReq({ user: who.trainer }, payload),
    });
    expect(await stateOf(course)).toBe("draft");
  });
});

describe("an incomplete course", () => {
  const VIDEO = "Collez l’adresse d’une vidéo YouTube ou Vimeo";
  const image = () => lessonBlock("figure", { alt: "Un schéma" });

  /** Every kind of gap: two lessons, an empty module, no training. Another lesson is held back. */
  async function incompleteCourse(title: string) {
    const made = await newCourse(title);
    const shared = { module: made.module, tenant: tenantId.upwilling };
    const add = (data: object) =>
      payload.create({
        collection: "lessons",
        data: { ...shared, ...data },
        draft: true,
        ...system,
      });
    await payload.update({
      collection: "lessons",
      id: made.lesson,
      data: { title: "Images", content: richText([image(), paragraphNode("x"), image()]) },
      draft: true,
      ...system,
    });
    const video = lessonBlock("video", { title: "V", url: "https://example.test/v" });
    const other = await add({ title: "Vidéo", content: richText([video]) });
    await add({ title: "Plus tard", heldBack: true });
    const empty = await payload.create({
      collection: "modules",
      data: { title: "Vide", course: made.course, tenant: tenantId.upwilling },
      draft: true,
      ...system,
    });
    await payload.update({
      collection: "courses",
      id: made.course,
      data: { training: null } as never,
      draft: true,
      ...system,
    });
    return { ...made, video: other.id, empty: empty.id };
  }

  const gapsFor = async (course: number, name: Who) => {
    const req = await createLocalReq({ user: who[name] }, payload);
    req.routeParams = { id: String(course) };
    const response = await readCourseGaps(req);
    return ((await response.json()) as { gaps: CourseGap[] }).gaps;
  };
  const complete = async ({
    lesson,
    video,
    empty,
  }: Awaited<ReturnType<typeof incompleteCourse>>) => {
    const content = richText([paragraphNode("Complet")]);
    for (const id of [lesson, video]) {
      await payload.update({
        collection: "lessons",
        id,
        data: { content },
        draft: true,
        ...as("trainer"),
      });
    }
    await payload.delete({ collection: "modules", id: empty, ...as("trainer") });
  };

  it("is not sent to review: every lesson, block and empty module is named", async () => {
    const made = await incompleteCourse("Tout à compléter");
    await expect(review(made.course, "submitted", "trainer")).rejects.toThrow(
      "Le cours est à compléter avant de l’envoyer : module « Vide » ; leçon « Images » ; leçon « Vidéo ». Le détail",
    );
    expect(await stateOf(made.course)).toBe("draft");

    const gaps = await gapsFor(made.course, "trainer");
    expect(gaps.map(({ kind, title, byAcademy }) => [kind, title, byAcademy])).toEqual([
      ["course", "Tout à compléter", true],
      ["module", "Vide", false],
      ["lesson", "Images", false],
      ["lesson", "Vidéo", false],
    ]);
    const [training, module, images, video] = gaps.map(({ problems }) => problems);
    expect(training).toEqual([expect.stringMatching(/^Formation du catalogue : /)]);
    expect(module).toEqual(["Aucune leçon."]);
    expect(images).toEqual([
      expect.stringMatching(/^« Image » n° 1 — Fichier : /),
      expect.stringMatching(/^« Image » n° 2 — Fichier : /),
    ]);
    expect(video).toEqual([expect.stringContaining(`Adresse de la vidéo : ${VIDEO}`)]);
  });

  it("is sent without its training, which the trainer cannot choose, but not published without it", async () => {
    const made = await incompleteCourse("Sans formation");
    await complete(made);
    await review(made.course, "submitted", "trainer");
    expect(await stateOf(made.course)).toBe("submitted");
    await expect(publish(made.course)).rejects.toThrow(
      /^Le cours est à compléter avant de le publier : Formation du catalogue/,
    );
    // Chosen on the screen from which it is published.
    const { reviewRound } = await read(made.course);
    await payload.update({
      collection: "courses",
      id: made.course,
      data: { _status: "published", training, reviewRound: reviewRound ?? null },
      ...as("manager"),
    });
    expect(await stateOf(made.course)).toBe("published");
    expect(await gapsFor(made.course, "manager")).toEqual([]);
  });

  it("is refused by the publication with everything at once, and nothing goes online", async () => {
    const made = await incompleteCourse("Refusé en une fois");
    // As if it had been submitted before this check existed.
    await payload.db.create({
      collection: "course-reviews",
      data: {
        course: made.course,
        kind: "submitted",
        side: "trainer",
        tenant: tenantId.upwilling,
      },
    });
    await expect(publish(made.course)).rejects.toThrow(
      /publier : Formation du catalogue.* ; module « Vide » ; leçon « Images » ; leçon « Vidéo »\./,
    );
    expect(await stateOf(made.course)).toBe("submitted");
    expect((await liveLesson(made.lesson))._status).toBe("draft");
  });

  it("tells what it lacks to the academy and its trainer only", async () => {
    const { course } = await incompleteCourse("Privé");
    for (const name of ["otherTrainer", "editor", "learner", "associationManager"] as const) {
      await expect(gapsFor(course, name)).rejects.toThrow(NOT_YOUR_COURSE_MESSAGE);
    }
  });

  it("shows the latest version of a lesson first in its history", async () => {
    const { lesson } = await newCourse("Historique");
    await saveLesson(lesson, "Version 2");
    const { docs } = await payload.findVersions({
      collection: "lessons",
      where: { parent: { equals: lesson } },
      ...as("trainer"),
    });
    expect(docs.map(({ version }) => version.title)).toEqual(["Version 2", "Version 1"]);
  });
});

describe("a submitted course", () => {
  it("does not change under the reader's eyes, until its trainer takes it back", async () => {
    const { course, module, lesson } = await newCourse("Figé");
    await review(course, "submitted", "trainer");
    const attempts = {
      course: () =>
        payload.update({
          collection: "courses",
          id: course,
          data: { title: "Changé" },
          ...as("trainer"),
        }),
      lesson: () => saveLesson(lesson, "Changée"),
      newModule: () =>
        payload.create({
          collection: "modules",
          data: { title: "Ajouté", course },
          draft: true,
          ...as("trainer"),
        }),
      newLesson: () =>
        payload.create({
          collection: "lessons",
          data: { title: "Ajoutée", module, content: richText([paragraphNode("x")]) },
          draft: true,
          ...as("trainer"),
        }),
      deletedLesson: () => payload.delete({ collection: "lessons", id: lesson, ...as("trainer") }),
    };
    for (const [name, attempt] of Object.entries(attempts)) {
      await expect(attempt(), name).rejects.toThrow();
    }
    await expect(attempts.newLesson()).rejects.toThrow(REVIEW_MESSAGES.frozen);

    await review(course, "resumed", "trainer");
    expect(await stateOf(course)).toBe("draft");
    await saveLesson(lesson, "Changée");
  });

  it("refuses a Markdown import from its trainer too", async () => {
    const { course, lesson } = await newCourse("Import figé");
    const { token } = await payload.login({
      collection: "users",
      data: { email: SEED_TRAINER.email, password: SEED_STAFF_PASSWORD },
    });
    const importFile = async () => {
      const slug = ["lessons", String(lesson), "markdown"];
      const response = await REST_POST(config)(
        new Request(`http://admin.localhost:3000/api/${slug.join("/")}?save=true`, {
          method: "POST",
          body: "# Importée\n\nUn texte.\n",
          headers: { Authorization: `JWT ${token}`, "Content-Type": "text/markdown" },
        }),
        { params: Promise.resolve({ slug }) },
      );
      return response.status;
    };
    const latest = () =>
      payload.findByID({ collection: "lessons", id: lesson, draft: true, ...system });
    await review(course, "submitted", "trainer");
    const before = await latest();
    expect(await importFile()).toBe(404);
    expect(await latest()).toEqual(before);

    // The same request is accepted once the course is taken back.
    await review(course, "resumed", "trainer");
    expect(await importFile()).toBe(200);
    expect((await latest()).title).toBe("Importée");
  });

  it("is published only from a screen that shows this submission", async () => {
    const { course, lesson } = await newCourse("Écran ancien");
    await review(course, "submitted", "trainer");
    const { reviewRound: seen } = await read(course);
    await review(course, "resumed", "trainer");
    await saveLesson(lesson, "Jamais relue");
    await expect(publish(course, seen ?? null)).rejects.toThrow(REVIEW_MESSAGES.notSubmitted);
    await review(course, "submitted", "trainer");
    await expect(publish(course, seen ?? null)).rejects.toThrow(REVIEW_MESSAGES.changed);
    // « Publier » from the list, or a call that does not say what was read.
    await expect(
      payload.update({
        collection: "courses",
        id: course,
        data: { _status: "published" },
        ...as("manager"),
      }),
    ).rejects.toThrow(REVIEW_MESSAGES.changed);
    expect((await liveLesson(lesson))._status).toBe("draft");
    await publish(course);
    expect((await liveLesson(lesson)).title).toBe("Jamais relue");
  });
});

describe("at the same moment", () => {
  const outcomes = (results: PromiseSettledResult<unknown>[]) =>
    results.map(({ status }) => status).sort();

  it("two submissions count once, and the managers get one email each", async () => {
    const { course } = await newCourse("Double clic");
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => review(course, "submitted", "trainer")),
    );
    expect(outcomes(results)).toEqual(["fulfilled", "rejected", "rejected", "rejected"]);
    expect(await stepsOf(course)).toEqual(["submitted"]);
    expect((await reviewJobs()).map(({ recipientId }) => recipientId)).toEqual([who.manager.id]);
  });

  it("a change and a submission: the change is in the submitted version, or refused", async () => {
    for (let round = 0; round < 4; round += 1) {
      const { course, lesson } = await newCourse(`Croisement ${round}`);
      const [saved, submitted] = await Promise.allSettled([
        saveLesson(lesson, "Dernière minute"),
        review(course, "submitted", "trainer"),
      ]);
      expect(submitted.status).toBe("fulfilled");
      await publish(course);
      expect((await liveLesson(lesson)).title).toBe(
        saved.status === "fulfilled" ? "Dernière minute" : "Version 1",
      );
    }
  });

  it("a publication and a trainer who takes the course back: never an unread lesson online", async () => {
    for (let round = 0; round < 4; round += 1) {
      const { course, lesson } = await newCourse(`Reprise ${round}`);
      await review(course, "submitted", "trainer");
      const { reviewRound } = await read(course);
      const takeBackAndChange = async () => {
        await review(course, "resumed", "trainer");
        await saveLesson(lesson, "Jamais relue");
      };
      const [published] = await Promise.allSettled([
        publish(course, reviewRound ?? null),
        takeBackAndChange(),
      ]);
      const online = await liveLesson(lesson);
      expect(online._status === "published").toBe(published.status === "fulfilled");
      expect(online.title === "Jamais relue" && online._status === "published").toBe(false);
    }
  });
});

describe("comments", () => {
  it("are read by the academy and the course's trainer, nobody else", async () => {
    const { course, lesson } = await newCourse("Commenté");
    await review(course, "comment", "manager", { message: "Très clair.", lesson });
    await review(course, "comment", "trainer", { message: "Merci." });
    const list = (name: Who) =>
      payload.find({
        collection: "course-reviews",
        where: { course: { equals: course } },
        sort: "id",
        ...as(name),
      });
    for (const name of ["manager", "admin", "trainer"] as const) {
      expect((await list(name)).docs, name).toMatchObject([
        { message: "Très clair.", side: "academy", authorName: who.manager.name, lesson },
        { message: "Merci.", side: "trainer", authorName: who.trainer.name },
      ]);
    }
    // The name, never the manager's account or address.
    const { docs } = await payload.find({
      collection: "course-reviews",
      where: { course: { equals: course } },
      user: who.trainer,
      overrideAccess: false,
      depth: 1,
    });
    expect(JSON.stringify(docs)).not.toContain(who.manager.email);
    expect((await list("otherTrainer")).docs).toEqual([]);
    for (const name of ["editor", "associationManager", "learner"] as const) {
      await expect(list(name), name).rejects.toThrow();
    }
    await expect(
      payload.find({ collection: "course-reviews", overrideAccess: false }),
    ).rejects.toThrow();
  });

  it("are signed and dated by the server, on one's own course only", async () => {
    const { course } = await newCourse("Signé");
    const before = Date.now();
    const { id } = await review(course, "comment", "trainer", {
      message: "  Bonjour  ",
      side: "academy",
      author: who.manager.id,
      createdAt: "2020-01-01T00:00:00.000Z",
      tenant: tenantId.careerboost,
    });
    const stored = await payload.findByID({ collection: "course-reviews", id, ...system });
    expect(stored).toMatchObject({
      message: "Bonjour",
      side: "trainer",
      author: who.trainer.id,
      tenant: tenantId.upwilling,
    });
    expect(new Date(stored.createdAt).getTime()).toBeGreaterThanOrEqual(before);

    for (const kind of ["comment", "submitted", "resumed"] as const) {
      await expect(
        review(course, kind, "otherTrainer", { message: "Intrus" }),
        kind,
      ).rejects.toThrow(NOT_YOUR_COURSE_MESSAGE);
    }
    const other = await newCourse("Autre cours", who.otherTrainer);
    await expect(
      review(course, "comment", "trainer", { message: "x", lesson: other.lesson }),
    ).rejects.toThrow(REVIEW_MESSAGES.lesson);
    await expect(review(course, "comment", "trainer", { message: " " })).rejects.toThrow(
      REVIEW_MESSAGES.message,
    );
  });

  it("do not change; a manager may remove one, never a step", async () => {
    const { course } = await newCourse("Définitif");
    const comment = await review(course, "comment", "trainer", { message: "À retirer" });
    const step = await review(course, "submitted", "trainer");
    for (const name of ["trainer", "manager", "admin"] as const) {
      await expect(
        payload.update({
          collection: "course-reviews",
          id: comment.id,
          data: { message: "Réécrit" },
          ...as(name),
        }),
        name,
      ).rejects.toThrow();
    }
    const remove = (id: number, name: Who) =>
      payload.delete({ collection: "course-reviews", id, ...as(name) });
    await expect(remove(comment.id, "trainer")).rejects.toThrow();
    await expect(remove(step.id, "manager")).rejects.toThrow();
    await remove(comment.id, "manager");
    expect(await stepsOf(course)).toEqual(["submitted"]);
  });

  it("follow the course: gone with it, kept when a lesson goes, read by its new trainer", async () => {
    const { course, module, lesson } = await newCourse("Transmis");
    const comment = await review(course, "comment", "manager", { message: "Ici", lesson });
    await payload.update({
      collection: "courses",
      id: course,
      data: { trainer: who.otherTrainer.id },
      draft: true,
      ...as("manager"),
    });
    const target = { collection: "course-reviews", id: comment.id } as const;
    await expect(payload.findByID({ ...target, ...as("trainer") })).rejects.toThrow();
    expect((await payload.findByID({ ...target, ...as("otherTrainer") })).lesson).toBe(lesson);
    await payload.delete({ collection: "lessons", id: lesson, ...as("manager") });
    expect((await payload.findByID({ ...target, ...as("manager") })).lesson ?? null).toBeNull();
    await payload.delete({ collection: "modules", id: module, ...as("manager") });
    await payload.delete({ collection: "courses", id: course, ...as("manager") });
    expect(await stepsOf(course)).toEqual([]);
  });

  it("a learner who follows the course sees nothing of its review", async () => {
    await payload.update({
      collection: "site-settings",
      where: { "tenant.slug": { equals: "upwilling" } },
      data: { features: { onlineCourses: true } },
      ...system,
    });
    const { docs } = await payload.find({ collection: "courses", ...as("learner") });
    expect(docs).toHaveLength(1);
    expect(docs[0]?.reviewState ?? null).toBeNull();
    expect(docs[0]?.reviewRound ?? null).toBeNull();
  });
});

describe("emails", () => {
  it("tell the managers, then the trainer, once each, with the reason and a link", async () => {
    const { course } = await newCourse("Annoncé");
    await review(course, "submitted", "trainer");
    const link = `http://admin.localhost:3000/admin/collections/courses/${course}`;
    const [submitted, ...others] = await sentEmails();
    expect(others).toEqual([]);
    expect(submitted?.to).toBe(who.manager.email);
    expect(submitted?.subject).toContain("Cours à relire : « Annoncé »");
    expect(submitted?.text).toContain(link);

    await askChanges(course);
    const changes = await sentEmails();
    expect(changes.map(({ to }) => to)).toEqual([who.trainer.email]);
    expect(changes[0]?.text).toContain("Ajoutez un schéma.");
    await review(course, "submitted", "trainer");
    await emptyQueue();
    await publish(course);
    const published = await sentEmails();
    expect(published.map(({ to }) => to)).toEqual([who.trainer.email]);
    expect(published[0]?.subject).toContain("Cours publié");
    // A correction by the academy, and a comment, are not announced.
    await publish(course);
    await review(course, "comment", "manager", { message: "Bravo" });
    expect(await sentEmails()).toEqual([]);
  });

  it("are dropped once out of date, and never leave with a refused action", async () => {
    const { course, lesson } = await newCourse("Repris aussitôt");
    await review(course, "submitted", "trainer");
    await review(course, "resumed", "trainer");
    expect(await sentEmails()).toEqual([]);

    // The publication is refused by its last check: neither its step nor its email stays.
    await review(course, "submitted", "trainer");
    await emptyQueue();
    await payload.update({
      collection: "lessons",
      id: lesson,
      data: { title: "Vidée en relisant", content: richText([lessonBlock("figure", {})]) },
      draft: true,
      ...as("manager"),
    });
    await expect(publish(course)).rejects.toThrow("leçon « Vidée en relisant »");
    expect(await stateOf(course)).toBe("submitted");
    expect(await reviewJobs()).toEqual([]);
  });
});

describe("the first page of the admin", () => {
  it("lists what waits for a manager, and a trainer's own courses with their state", async () => {
    const { course } = await newCourse("En attente");
    await review(course, "submitted", "trainer");
    const waiting = await findCoursesAtWork(payload, who.manager);
    expect(waiting?.for).toBe("manager");
    expect(waiting?.courses.find(({ id }) => id === course)).toMatchObject({
      title: "En attente",
      state: "submitted",
    });
    expect(waiting?.courses.every(({ state }) => state === "submitted")).toBe(true);
    const own = await findCoursesAtWork(payload, who.trainer);
    expect(own?.courses.find(({ id }) => id === course)?.state).toBe("submitted");
    expect(own?.courses.map(({ title }) => title)).not.toContain(SEED_COURSES.draft.title);
    for (const name of ["editor", "associationManager", "learner"] as const) {
      expect(await findCoursesAtWork(payload, who[name]), name).toBeNull();
    }
    expect(await findCoursesAtWork(payload, null)).toBeNull();
  });
});

describe("prices and the catalogue", () => {
  it("are out of a trainer's reach", async () => {
    const { course } = await newCourse("Prix");
    const before = await payload.findByID({ collection: "trainings", id: training, ...system });
    await expect(
      payload.update({
        collection: "trainings",
        id: training,
        data: { priceExclTaxCents: 1 },
        ...as("trainer"),
      }),
    ).rejects.toThrow();
    for (const collection of ["promo-codes", "reduced-rates"] as const) {
      await expect(payload.find({ collection, ...as("trainer") }), collection).rejects.toThrow();
    }
    await payload.update({
      collection: "courses",
      id: course,
      data: { training: null } as never,
      ...as("trainer"),
    });
    expect((await read(course)).training).toBe(training);
    expect(await payload.findByID({ collection: "trainings", id: training, ...system })).toEqual(
      before,
    );
  });
});

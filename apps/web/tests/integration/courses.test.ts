import { REST_PATCH } from "@payloadcms/next/routes";
import {
  createLocalReq,
  getPayload,
  restoreVersionOperation,
  type CollectionSlug,
  type Payload,
  type Where,
} from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { paragraphNode, richText } from "../../scripts/seed-blocks-page";
import { lessonBlock, SEED_COURSES, SEED_OUTLINE, syntheticPng } from "../../scripts/seed-courses";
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
import { RESTORE_AS_DRAFT_MESSAGE } from "../../src/modules/lms/draft-saves";
import { BY_POSITION } from "../../src/modules/lms/collections/fields";
import { NOT_YOUR_COURSE_MESSAGE, OTHER_SITE_MESSAGE } from "../../src/modules/lms/hooks";
import { findLessonPreview } from "../../src/modules/lms/services/lesson-preview";
import config from "../../src/payload.config";
import { findActingUser, loadSiteIds, type ActingUser, type Site } from "./support";

// Online courses (Task 8.1): who may read, write and publish them, what stays a draft, and the order of modules and
// lessons. Every acting call passes the user and overrideAccess false, as the app does.
const COLLECTIONS = ["courses", "modules", "lessons", "course-files"] as const;
type Who =
  | "admin"
  | "manager"
  | "editor"
  | "trainer"
  | "otherTrainer"
  | "trainerWithoutSite"
  | "volunteer"
  | "associationManager"
  | "learner";

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const who = {} as Record<Who, ActingUser>;
/** The trainer's published course and the other trainer's draft, from the seed. */
const mine = { course: 0, module: 0, lesson: 0, file: 0 };
const theirs = { course: 0, module: 0, lesson: 0, file: 0 };

const as = (name: Who) => ({ user: who[name], overrideAccess: false, depth: 0 }) as const;
const system = { overrideAccess: true, depth: 0 } as const;

async function account(email: string, data: Partial<ActingUser>): Promise<ActingUser> {
  await payload.create({
    collection: "users",
    data: { email, password: "tests-only-password-1", _verified: true, ...data },
    ...system,
  });
  return findActingUser(payload, email);
}

/** What learners will be served: the live row, never a draft version. */
const live = {
  course: (id = mine.course) => payload.findByID({ collection: "courses", id, ...system }),
  lesson: (id = mine.lesson) => payload.findByID({ collection: "lessons", id, ...system }),
};
const latest = {
  course: (id = mine.course) =>
    payload.findByID({ collection: "courses", id, draft: true, ...system }),
  lesson: (id = mine.lesson) =>
    payload.findByID({ collection: "lessons", id, draft: true, ...system }),
};

const text = (value: string) => richText([paragraphNode(value)]);
let created = 0;
const pdf = () => pdfFile(`test-${(created += 1)}.pdf`);

/** A course with one module, made by the system, for tests that change or delete it. */
async function newCourse(title: string, trainer: ActingUser | null = who.trainer) {
  const { training } = await live.course();
  const course = await payload.create({
    collection: "courses",
    data: { title, training, trainer: trainer?.id ?? null, tenant: tenantId.upwilling },
    draft: true,
    ...system,
  });
  const part = await payload.create({
    collection: "modules",
    data: { title: `${title} : module`, course: course.id, tenant: tenantId.upwilling },
    draft: true,
    ...system,
  });
  return { course: course.id, module: part.id };
}

/** « Restaurer comme brouillon », as the admin's request does it: Payload's Local API ignores this flag. */
async function restoreAsDraft(collection: "courses" | "lessons", id: number | string, name: Who) {
  await restoreVersionOperation({
    collection: payload.collections[collection],
    id,
    draft: true,
    overrideAccess: false,
    req: await createLocalReq({ user: who[name] }, payload),
  });
}

const newLesson = (title: string, module: number, name: Who = "trainer", data = {}) =>
  payload.create({
    collection: "lessons",
    data: { title, module, content: text(title), tenant: tenantId.upwilling, ...data },
    draft: true,
    ...as(name),
  });

/** Submitted first when it has to be, then published from the screen that shows this submission (Task 8.4). */
async function publish(course: number, name: Who = "manager") {
  const read = () => payload.findByID({ collection: "courses", id: course, ...as(name) });
  if (["draft", "changesRequested"].includes((await read()).reviewState ?? "")) {
    await payload.create({
      collection: "course-reviews",
      data: { course, kind: "submitted" } as never,
      ...as(name),
    });
  }
  const { reviewRound } = await read();
  return payload.update({
    collection: "courses",
    id: course,
    data: { _status: "published", reviewRound: reviewRound ?? null },
    ...as(name),
  });
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, {} as Record<Site, number>);
  who.admin = await findActingUser(payload, SEED_ADMIN.email);
  who.manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  who.volunteer = await findActingUser(payload, SEED_STAFF.careerboost.email);
  who.trainer = await findActingUser(payload, SEED_TRAINER.email);
  who.otherTrainer = await findActingUser(payload, SEED_OTHER_TRAINER.email);
  who.learner = await findActingUser(payload, SEED_PUBLIC.email);
  who.editor = await account("redacteur.academie@example.test", {
    roles: ["staff"],
    tenants: [{ tenant: tenantId.upwilling, role: "editor" }],
  });
  who.associationManager = await account("responsable.asso@example.test", {
    roles: ["staff"],
    tenants: [{ tenant: tenantId.careerboost, role: "manager" }],
  });
  who.trainerWithoutSite = await account("formateur.sans.site@example.test", {
    roles: ["trainer"],
    tenants: [],
  });

  for (const [ids, { title }] of [
    [mine, SEED_COURSES.published],
    [theirs, SEED_COURSES.draft],
  ] as const) {
    const first = async (collection: CollectionSlug, where: Where) =>
      Number(
        (await payload.find({ collection, where, sort: "id", limit: 1, ...system })).docs[0]?.id,
      );
    ids.course = await first("courses", { title: { equals: title } });
    ids.module = await first("modules", { course: { equals: ids.course } });
    ids.lesson = await first("lessons", { course: { equals: ids.course } });
  }
  for (const ids of [mine, theirs]) {
    const file = await payload.create({
      collection: "course-files",
      data: { course: ids.course, tenant: tenantId.upwilling },
      file: pdf(),
      ...system,
    });
    ids.file = file.id;
  }
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe("who reads what", () => {
  it.each<[Who, "everything" | "own" | "nothing"]>([
    ["admin", "everything"],
    ["manager", "everything"],
    ["trainer", "own"],
    ["editor", "nothing"],
    ["trainerWithoutSite", "nothing"],
    ["volunteer", "nothing"],
    ["associationManager", "nothing"],
    ["learner", "nothing"],
  ])("%s: %s, drafts and versions included", async (name, expected) => {
    for (const collection of COLLECTIONS) {
      const inCourse = collection === "courses" ? "id" : "course";
      const drafts = [undefined, true];
      for (const draft of drafts) {
        const read = payload.find({
          collection,
          limit: 0,
          ...(draft === undefined ? {} : { draft }),
          ...as(name),
        });
        if (expected === "nothing") {
          await expect(read, collection).rejects.toThrow();
          continue;
        }
        const courses = new Set(
          (await read).docs.map((doc) => (doc as unknown as Record<string, number>)[inCourse]),
        );
        expect(courses.has(mine.course), collection).toBe(true);
        expect(courses.has(theirs.course), collection).toBe(expected === "everything");
      }
      if (collection === "course-files") {
        continue;
      }
      const versions = payload.findVersions({ collection, limit: 0, ...as(name) });
      if (expected === "nothing") {
        await expect(versions, collection).rejects.toThrow();
        continue;
      }
      const parents = (await versions).docs.map(({ parent }) => parent);
      const key = { courses: "course", modules: "module", lessons: "lesson" } as const;
      expect(parents, collection).toContain(mine[key[collection]]);
      expect(parents.includes(theirs[key[collection]]), collection).toBe(expected === "everything");
    }
  });

  it("visitors: nothing", async () => {
    for (const collection of COLLECTIONS) {
      await expect(payload.find({ collection, overrideAccess: false })).rejects.toThrow();
    }
  });

  it("nobody but managers and trainers writes", async () => {
    for (const name of [
      "editor",
      "trainerWithoutSite",
      "volunteer",
      "associationManager",
      "learner",
    ] as const) {
      await expect(
        payload.create({
          collection: "courses",
          data: { title: "Intrus", tenant: tenantId.upwilling },
          draft: true,
          ...as(name),
        }),
        name,
      ).rejects.toThrow();
      await expect(
        payload.update({
          collection: "lessons",
          id: mine.lesson,
          data: { title: "Intrus" },
          ...as(name),
        }),
        name,
      ).rejects.toThrow();
    }
  });
});

describe("the other site", () => {
  it("never holds a course: a super admin is told to change site", async () => {
    await expect(
      payload.create({
        collection: "courses",
        data: { title: "Mauvais site", tenant: tenantId.careerboost },
        draft: true,
        ...as("admin"),
      }),
    ).rejects.toThrow(OTHER_SITE_MESSAGE);
  });
});

describe("a trainer", () => {
  it("cannot read, change or delete anything in someone else's course", async () => {
    for (const [collection, id] of [
      ["courses", theirs.course],
      ["modules", theirs.module],
      ["lessons", theirs.lesson],
      ["course-files", theirs.file],
    ] as const) {
      const target = { collection, id, ...as("trainer") };
      await expect(payload.findByID(target), collection).rejects.toThrow();
      await expect(payload.update({ ...target, data: {} }), collection).rejects.toThrow();
      await expect(payload.delete(target), collection).rejects.toThrow();
    }
  });

  it("cannot put a module, a lesson or a file in someone else's course", async () => {
    await expect(
      payload.create({
        collection: "modules",
        data: { title: "Intrus", course: theirs.course },
        draft: true,
        ...as("trainer"),
      }),
    ).rejects.toThrow(NOT_YOUR_COURSE_MESSAGE);
    await expect(newLesson("Intrus", theirs.module)).rejects.toThrow(NOT_YOUR_COURSE_MESSAGE);
    await expect(
      payload.update({
        collection: "lessons",
        id: mine.lesson,
        data: { module: theirs.module },
        ...as("trainer"),
      }),
    ).rejects.toThrow(NOT_YOUR_COURSE_MESSAGE);
    await expect(
      payload.create({
        collection: "course-files",
        data: { course: theirs.course },
        file: pdf(),
        ...as("trainer"),
      }),
    ).rejects.toThrow(NOT_YOUR_COURSE_MESSAGE);
  });

  it("owns the course they create, whatever trainer, site, training or status they send", async () => {
    const course = await payload.create({
      collection: "courses",
      data: {
        title: "Nouveau cours",
        trainer: who.otherTrainer.id,
        training: 1,
        tenant: tenantId.careerboost,
        _status: "published",
      },
      ...as("trainer"),
    });
    expect(course).toMatchObject({
      trainer: who.trainer.id,
      tenant: tenantId.upwilling,
      _status: "draft",
    });
    expect(course.training ?? null).toBeNull();
    const after = await payload.update({
      collection: "courses",
      id: course.id,
      data: { trainer: who.otherTrainer.id, training: 1 },
      ...as("trainer"),
    });
    expect(after.trainer).toBe(who.trainer.id);
    expect(after.training ?? null).toBeNull();
  });

  it("cannot publish a course, a module or a lesson", async () => {
    for (const [collection, id] of [
      ["courses", mine.course],
      ["modules", mine.module],
      ["lessons", mine.lesson],
    ] as const) {
      for (const draft of [false, true]) {
        await expect(
          payload.update({
            collection,
            id,
            data: { _status: "published" },
            draft,
            ...as("trainer"),
          }),
          collection,
        ).rejects.toThrow();
      }
    }
  });

  it("never changes or withdraws what is online, even without the draft flag", async () => {
    const before = { course: await live.course(), lesson: await live.lesson() };
    const attempts: Parameters<typeof payload.update<"courses", object>>[0][] = [
      { data: { title: "En ligne" } } as never,
      { data: { _status: "draft" } } as never,
      { data: { title: "En ligne" }, unpublishAllLocales: true } as never,
    ];
    for (const attempt of attempts) {
      await payload
        .update({ ...attempt, collection: "courses", id: mine.course, ...as("trainer") } as never)
        .catch(() => undefined);
      await payload
        .update({ ...attempt, collection: "lessons", id: mine.lesson, ...as("trainer") } as never)
        .catch(() => undefined);
    }
    expect(await live.course()).toEqual(before.course);
    expect(await live.lesson()).toEqual(before.lesson);
    expect((await latest.lesson()).title).toBe("En ligne");
  });

  it("changes nothing online through the REST API's publication flags, one document or many", async () => {
    const { token } = await payload.login({
      collection: "users",
      data: { email: SEED_TRAINER.email, password: SEED_STAFF_PASSWORD },
    });
    const patch = (segments: string[], query: Record<string, string>, title: string) => {
      const body = JSON.stringify({ title });
      const url = `http://admin.localhost:3000/api/${segments.join("/")}?${new URLSearchParams(query)}`;
      return REST_PATCH(config)(
        new Request(url, {
          method: "PATCH",
          body,
          headers: {
            Authorization: `JWT ${token}`,
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(body)),
          },
        }),
        { params: Promise.resolve({ slug: segments }) },
      );
    };
    const before = { course: await live.course(), lesson: await live.lesson() };
    expect(before.course._status).toBe("published");
    expect(before.lesson._status).toBe("published");

    for (const [collection, id] of [
      ["courses", mine.course],
      ["lessons", mine.lesson],
    ] as const) {
      // The request is a real, accepted one: without any flag it saves a draft.
      const plain = await patch([collection, String(id)], {}, "Par l’API");
      expect(plain.status, collection).toBe(200);
      const saved = await payload.findByID({ collection, id, draft: true, ...system });
      expect(saved).toMatchObject({ title: "Par l’API", _status: "draft" });

      for (const flag of [
        { publishSpecificLocale: "fr" },
        { publishAllLocales: "true" },
        { unpublishAllLocales: "true" },
      ]) {
        for (const draft of [{}, { draft: "false" }, { draft: "true" }]) {
          const query = { ...flag, ...draft };
          const label = `${collection} ${JSON.stringify(query)}`;
          const many = { ...query, "where[id][equals]": String(id) };
          expect((await patch([collection, String(id)], query, label)).status, label).not.toBe(401);
          expect((await patch([collection], many, label)).status, label).not.toBe(401);
          expect(await live.course(), label).toEqual(before.course);
          expect(await live.lesson(), label).toEqual(before.lesson);
        }
      }
    }
  });

  it("restores an old version as a draft only", async () => {
    const before = await live.course();
    const { docs } = await payload.findVersions({
      collection: "courses",
      where: { parent: { equals: mine.course } },
      sort: "createdAt",
      limit: 1,
      ...as("trainer"),
    });
    const id = docs[0]?.id ?? 0;
    await expect(
      payload.restoreVersion({ collection: "courses", id: String(id), ...as("trainer") }),
    ).rejects.toThrow(RESTORE_AS_DRAFT_MESSAGE);
    expect(await live.course()).toEqual(before);
    await restoreAsDraft("courses", id, "trainer");
    expect(await live.course()).toEqual(before);
    expect(await latest.course()).toMatchObject({ _status: "draft", trainer: who.trainer.id });
  });

  it("deletes a lesson that never went online, not one that did, nor a course or a file", async () => {
    const draft = await newLesson("Brouillon à supprimer", mine.module);
    await payload.delete({ collection: "lessons", id: draft.id, ...as("trainer") });
    for (const [collection, id] of [
      ["lessons", mine.lesson],
      ["courses", mine.course],
      ["course-files", mine.file],
    ] as const) {
      await expect(
        payload.delete({ collection, id, ...as("trainer") }),
        collection,
      ).rejects.toThrow();
    }
  });

  it("adds files but does not replace one, which could be in an online lesson", async () => {
    await payload.create({
      collection: "course-files",
      data: { course: mine.course },
      file: pdf(),
      ...as("trainer"),
    });
    await expect(
      payload.update({
        collection: "course-files",
        id: mine.file,
        data: {},
        file: pdf(),
        ...as("trainer"),
      }),
    ).rejects.toThrow();
  });

  it("reads the academy in the site list, which the admin's site menu needs, and only it", async () => {
    const { docs } = await payload.find({ collection: "tenants", ...as("trainer") });
    expect(docs.map(({ slug }) => slug)).toEqual(["upwilling"]);
  });
});

describe("who a course belongs to", () => {
  const assign = (course: number, trainer: number, name: Who) =>
    payload.update({
      collection: "courses",
      id: course,
      data: { trainer },
      draft: true,
      ...as(name),
    });

  it("changes at once, without waiting for a publication, and touches nothing else online", async () => {
    const { course, module } = await newCourse("Cours transmis");
    await newLesson("Leçon", module);
    await publish(course);
    const before = await live.course(course);
    await payload.update({
      collection: "courses",
      id: course,
      data: { title: "Titre en préparation" },
      ...as("trainer"),
    });
    await assign(course, who.otherTrainer.id, "admin");

    const target = { collection: "courses", id: course, draft: true } as const;
    await expect(payload.findByID({ ...target, ...as("trainer") })).rejects.toThrow();
    expect((await payload.findByID({ ...target, ...as("otherTrainer") })).title).toBe(
      "Titre en préparation",
    );
    const versions = await payload.findVersions({
      collection: "courses",
      where: { parent: { equals: course } },
      ...as("trainer"),
    });
    expect(versions.totalDocs).toBe(0);
    const { updatedAt: _before, ...expected } = { ...before, trainer: who.otherTrainer.id };
    const { updatedAt: _after, ...after } = await live.course(course);
    expect(after).toEqual(expected);
  });

  it("is the academy's decision", async () => {
    const { course } = await newCourse("Cours non transmis");
    await assign(course, who.otherTrainer.id, "trainer");
    expect((await latest.course(course)).trainer).toBe(who.trainer.id);
    await assign(course, who.otherTrainer.id, "manager");
    expect((await live.course(course)).trainer).toBe(who.otherTrainer.id);
  });
});

describe("a manager", () => {
  it("publishes a course with the latest version of its modules and lessons, not the ones held back", async () => {
    const { course, module } = await newCourse("Cours à publier");
    const ready = await newLesson("Prête", module);
    const heldBack = await newLesson("Pas prête", module, "trainer", { heldBack: true });
    await payload.update({
      collection: "lessons",
      id: ready.id,
      data: { title: "Prête, corrigée" },
      ...as("trainer"),
    });
    await publish(course);
    expect(await live.course(course)).toMatchObject({ _status: "published" });
    expect(await live.lesson(ready.id)).toMatchObject({
      _status: "published",
      title: "Prête, corrigée",
    });
    expect((await live.lesson(heldBack.id))._status).toBe("draft");

    // A new version is prepared: the course stays online unchanged until it is published again.
    await payload.update({
      collection: "lessons",
      id: ready.id,
      data: { title: "Version 2" },
      ...as("manager"),
    });
    expect((await live.lesson(ready.id)).title).toBe("Prête, corrigée");
    await publish(course);
    expect((await live.lesson(ready.id)).title).toBe("Version 2");
  });

  it("does not publish a module or a lesson on its own", async () => {
    await expect(
      payload.update({
        collection: "lessons",
        id: theirs.lesson,
        data: { _status: "published" },
        ...as("manager"),
      }),
    ).rejects.toThrow();
  });

  it("restores an old version of a lesson as a draft only", async () => {
    const before = await live.lesson();
    const { docs } = await payload.findVersions({
      collection: "lessons",
      where: { parent: { equals: mine.lesson } },
      sort: "createdAt",
      limit: 1,
      ...as("manager"),
    });
    const id = docs[0]?.id ?? 0;
    await expect(
      payload.restoreVersion({ collection: "lessons", id: String(id), ...as("manager") }),
    ).rejects.toThrow(RESTORE_AS_DRAFT_MESSAGE);
    await restoreAsDraft("lessons", id, "manager");
    expect(await live.lesson()).toEqual(before);
    expect((await latest.lesson()).title).toBe(docs[0]?.version.title);
  });

  it("is told which lesson is incomplete, and nothing is published", async () => {
    const { course, module } = await newCourse("Cours incomplet");
    const good = await newLesson("Complète", module);
    await payload.create({
      collection: "lessons",
      data: {
        title: "Vidéo à corriger",
        module,
        content: richText([lessonBlock("video", { title: "V", url: "https://example.test/v" })]),
      },
      draft: true,
      ...as("trainer"),
    });
    // Already submitted, by an earlier version of the site for instance: the publication refuses it too.
    await payload.db.create({
      collection: "course-reviews",
      data: { course, kind: "submitted", side: "trainer", tenant: tenantId.upwilling },
    });
    await expect(publish(course)).rejects.toThrow(
      "Le cours est à compléter avant de le publier : leçon « Vidéo à corriger ».",
    );
    expect((await live.course(course))._status).toBe("draft");
    expect((await live.lesson(good.id))._status).toBe("draft");
  });

  it("cannot publish a course without its training", async () => {
    const { course, module } = await newCourse("Sans formation");
    await newLesson("Leçon", module);
    await payload.update({
      collection: "courses",
      id: course,
      // Not allowed by the types: a draft may still be saved without it.
      data: { training: null as unknown as number },
      draft: true,
      ...as("manager"),
    });
    await expect(publish(course)).rejects.toThrow(/avant de le publier : Formation du catalogue/);
  });

  it("cannot delete a course or a module that still has content", async () => {
    const { course, module } = await newCourse("Cours à supprimer");
    const other = await payload.create({
      collection: "modules",
      data: { title: "Autre", course },
      draft: true,
      ...as("manager"),
    });
    const lesson = await newLesson("Leçon", module, "manager");
    const remove = (collection: "courses" | "modules" | "lessons" | "course-files", id: number) =>
      payload.delete({ collection, id, ...as("manager") });
    await expect(remove("courses", course)).rejects.toThrow(/supprimez-les/);
    await expect(remove("modules", module)).rejects.toThrow(/leçons/);
    // Moved in a draft: the lesson is in the other module now.
    await payload.update({
      collection: "lessons",
      id: lesson.id,
      data: { module: other.id },
      ...as("manager"),
    });
    await remove("modules", module);
    await expect(remove("modules", other.id)).rejects.toThrow(/leçons/);
    expect((await latest.lesson(lesson.id)).module).toBe(other.id);
    await remove("lessons", lesson.id);
    await remove("modules", other.id);
    const file = await payload.create({
      collection: "course-files",
      data: { course },
      file: pdf(),
      ...as("manager"),
    });
    await expect(remove("courses", course)).rejects.toThrow(/fichiers/);
    await remove("course-files", file.id);
    await remove("courses", course);
  });
});

describe("order", () => {
  /** The titles of a course as the admin and, later, the learner's page list them. */
  async function outline(course: number, draft: boolean) {
    const list = {
      depth: 0,
      pagination: false,
      overrideAccess: true,
      draft,
      sort: BY_POSITION,
    } as const;
    const { docs } = await payload.find({
      collection: "modules",
      where: { course: { equals: course } },
      ...list,
    });
    return Promise.all(
      docs.map(async ({ id, title }) => {
        const lessons = await payload.find({
          collection: "lessons",
          where: { module: { equals: id } },
          ...list,
        });
        return { module: title, lessons: lessons.docs.map((lesson) => lesson.title) };
      }),
    );
  }

  it("follows the creation by default", async () => {
    const expected = SEED_OUTLINE.map(({ module, lessons }) => ({ module, lessons: [...lessons] }));
    const [first] = await outline(mine.course, false);
    expect(first).toEqual(expected[0]);
    expect((await outline(mine.course, false)).map(({ module }) => module)).toEqual(
      expected.map(({ module }) => module),
    );
  });

  it("is prepared as a draft, and goes online with the course", async () => {
    const { course, module } = await newCourse("Cours ordonné");
    const ids: number[] = [];
    for (const title of ["A", "B", "C"]) {
      ids.push((await newLesson(title, module)).id);
    }
    await publish(course);
    const titles = async (draft: boolean) => (await outline(course, draft))[0]?.lessons;
    expect(await titles(false)).toEqual(["A", "B", "C"]);

    // C first; then a new lesson, still last.
    await payload.update({
      collection: "lessons",
      id: ids[2] ?? 0,
      data: { position: 0.5 },
      ...as("trainer"),
    });
    await newLesson("D", module);
    expect(await titles(true)).toEqual(["C", "A", "B", "D"]);
    expect((await titles(false))?.slice(0, 3)).toEqual(["A", "B", "C"]);
    // The publication checks what the drafts did not: a decimal is allowed online too.
    await publish(course);
    expect(await titles(false)).toEqual(["C", "A", "B", "D"]);
    await payload.update({
      collection: "lessons",
      id: ids[2] ?? 0,
      data: { position: 1 },
      ...as("trainer"),
    });
    await payload.update({
      collection: "lessons",
      id: ids[0] ?? 0,
      data: { position: 3 },
      ...as("trainer"),
    });
    await publish(course);
    expect(await titles(false)).toEqual(["C", "B", "A", "D"]);
  });

  it("is the one of the lists shown in the course and the module", async () => {
    const course = await payload.findByID({
      collection: "courses",
      id: mine.course,
      draft: true,
      depth: 1,
      user: who.trainer,
      overrideAccess: false,
    });
    const listed = (course.modules?.docs ?? []) as { title: string }[];
    expect(listed.map(({ title }) => title)).toEqual(SEED_OUTLINE.map(({ module }) => module));
  });
});

describe("the content of a lesson", () => {
  const withFile = (file: number) => ({
    content: richText([lessonBlock("resource", { file, label: "Fiche" })]),
  });

  it("uses the files of its own course only, drafts included", async () => {
    const save = (file: number) =>
      payload.update({
        collection: "lessons",
        id: mine.lesson,
        data: withFile(file),
        ...as("trainer"),
      });
    await expect(save(theirs.file)).rejects.toThrow(/autre cours/);
    await expect(save(999_999)).rejects.toThrow(/n’existe plus/);
    await save(mine.file);
  });

  it("stays in its course", async () => {
    await expect(
      payload.update({
        collection: "lessons",
        id: mine.lesson,
        data: { module: theirs.module },
        ...as("manager"),
      }),
    ).rejects.toThrow(/même cours/);
    const moved = await payload.update({
      collection: "modules",
      id: mine.module,
      data: { course: theirs.course },
      ...as("manager"),
    });
    expect(moved.course).toBe(mine.course);
  });

  it("refuses files of another type, whatever their name says", async () => {
    const png = await syntheticPng("image.png");
    const html = Buffer.from("<script>alert(1)</script>");
    for (const file of [
      { ...png, data: html, size: html.length },
      { data: html, mimetype: "text/html", name: "page.html", size: html.length },
      { data: html, mimetype: "image/svg+xml", name: "image.svg", size: html.length },
    ]) {
      await expect(
        payload.create({
          collection: "course-files",
          data: { course: mine.course },
          file,
          ...as("trainer"),
        }),
        file.name,
      ).rejects.toThrow();
    }
  });
});

describe("the preview of a lesson", () => {
  const preview = (name: Who, id = mine.lesson) => findLessonPreview(who[name], String(id));

  it("shows the latest draft, with its files, to managers and the course's trainer", async () => {
    await payload.update({
      collection: "lessons",
      id: mine.lesson,
      data: { title: "Aperçu du brouillon" },
      ...as("trainer"),
    });
    for (const name of ["admin", "manager", "trainer"] as const) {
      const found = await preview(name);
      expect(found?.lesson.title, name).toBe("Aperçu du brouillon");
      expect(found?.courseTitle, name).toBe((await latest.course()).title);
      const [node] = found?.lesson.content.root.children ?? [];
      const { file } = (node as unknown as { fields: { file: Record<string, unknown> } }).fields;
      expect(file.url, name).toMatch(/^\/api\/course-files\/file\//);
    }
  });

  it("answers null to everyone else, like for a lesson that does not exist", async () => {
    for (const name of ["otherTrainer", "editor", "volunteer", "learner"] as const) {
      expect(await preview(name), name).toBeNull();
    }
    expect(await findLessonPreview(null, String(mine.lesson))).toBeNull();
    for (const id of ["999999", "0", "abc", "1e3", "99999999999"]) {
      expect(await findLessonPreview(who.admin, id), id).toBeNull();
    }
  });
});

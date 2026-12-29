import { readFile } from "node:fs/promises";
import path from "node:path";

import { REST_GET, REST_POST } from "@payloadcms/next/routes";
import { strFromU8, unzipSync } from "fflate";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SEED_COURSES, SEED_OUTLINE } from "../../scripts/seed-courses";
import {
  SEED_OTHER_TRAINER,
  SEED_PUBLIC,
  SEED_STAFF,
  SEED_STAFF_PASSWORD,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import type { ExportStorage } from "../../src/modules/lms/exports/storage";
import { MAX_MARKDOWN_BYTES } from "../../src/modules/lms/markdown/read-markdown";
import { exportPublishedCourses, MAX_EXPORTS } from "../../src/modules/lms/services/export-courses";
import type { LessonImportAnswer } from "../../src/modules/lms/services/import-lesson";
import type { Lesson } from "../../src/payload-types";
import config from "../../src/payload.config";
import { findActingUser, type ActingUser } from "./support";

// Markdown import and export (Task 8.5): who may, that only a draft changes, and what an export holds. The conversion
// itself has its own unit tests (src/modules/lms/markdown).
type Who = "manager" | "trainer" | "otherTrainer" | "volunteer" | "learner";

let payload: Payload;
const who = {} as Record<Who, ActingUser>;
const tokens = new Map<Who, string>();
const ids = { course: 0, lesson: 0, draftCourse: 0 };
const system = { overrideAccess: true, depth: 0 } as const;

const live = () => payload.findByID({ collection: "lessons", id: ids.lesson, ...system });
const latest = () =>
  payload.findByID({ collection: "lessons", id: ids.lesson, draft: true, ...system });

/** A real request to Payload's REST API, as the button of the admin sends it. */
async function call(name: Who | null, address: string, body?: BodyInit): Promise<Response> {
  const token = name === null ? undefined : tokens.get(name);
  const url = `http://admin.localhost:3000/api/${address}`;
  const headers = token === undefined ? {} : { Authorization: `JWT ${token}` };
  const params = Promise.resolve({ slug: (address.split("?")[0] ?? "").split("/") });
  return body === undefined
    ? REST_GET(config)(new Request(url, { headers }), { params })
    : REST_POST(config)(
        new Request(url, {
          method: "POST",
          body,
          headers: { ...headers, "Content-Type": "text/markdown" },
        }),
        { params },
      );
}

async function importAs(name: Who | null, markdown: BodyInit, save = true) {
  const response = await call(name, `lessons/${ids.lesson}/markdown?save=${save}`, markdown);
  return {
    status: response.status,
    answer: (await response.json()) as LessonImportAnswer,
  };
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  for (const [name, email] of [
    ["manager", SEED_STAFF.upwilling.email],
    ["trainer", SEED_TRAINER.email],
    ["otherTrainer", SEED_OTHER_TRAINER.email],
    ["volunteer", SEED_STAFF.careerboost.email],
    ["learner", SEED_PUBLIC.email],
  ] as const) {
    who[name] = await findActingUser(payload, email);
    const { token } = await payload.login({
      collection: "users",
      data: { email, password: SEED_STAFF_PASSWORD },
    });
    tokens.set(name, token ?? "");
  }
  // The seeded learner follows the course: they read the lesson, and still may not write it.
  await payload.update({
    collection: "site-settings",
    where: { "tenant.slug": { equals: "upwilling" } },
    data: { features: { onlineCourses: true } },
    overrideAccess: true,
  });
  const courseId = async (title: string) =>
    (await payload.find({ collection: "courses", where: { title: { equals: title } }, ...system }))
      .docs[0]?.id ?? 0;
  ids.course = await courseId(SEED_COURSES.published.title);
  ids.draftCourse = await courseId(SEED_COURSES.draft.title);
  const { docs } = await payload.find({
    collection: "lessons",
    where: { title: { equals: SEED_OUTLINE[0].lessons[0] } },
    ...system,
  });
  ids.lesson = docs[0]?.id ?? 0;
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe("import", () => {
  it.each<[Who | null]>([["otherTrainer"], ["volunteer"], ["learner"], [null]])(
    "%s: not found, checked or saved",
    async (name) => {
      const before = await latest();
      for (const save of [true, false]) {
        const { status, answer } = await importAs(name, "Texte", save);
        expect(status).toBe(404);
        // Nothing about the course's files either.
        expect(answer.remarks).toHaveLength(1);
      }
      expect(await latest()).toEqual(before);
    },
  );

  it("checking changes nothing; saving makes a draft and keeps the old content", async () => {
    const before = await live();
    const versions = () =>
      payload.count({ collection: "lessons", overrideAccess: true }).then(() =>
        payload.countVersions({
          collection: "lessons",
          where: { parent: { equals: ids.lesson } },
          overrideAccess: true,
        }),
      );
    const { totalDocs } = await versions();
    // Payload renames a file whose name is taken in the folder, which outlives the test database.
    const { docs: images } = await payload.find({
      collection: "course-files",
      where: { and: [{ course: { equals: ids.course } }, { mimeType: { equals: "image/png" } }] },
      ...system,
    });
    const file = `# Un nouveau titre\n\nUn *texte*.\n\n![La carte](${images[0]?.filename ?? ""})\n\n![Absente](absente.png)\n`;
    const checked = await importAs("trainer", file, false);
    expect(checked).toMatchObject({
      status: 200,
      answer: { accepted: true, saved: false, title: "Un nouveau titre", remarks: [{ line: 7 }] },
    });
    expect((await versions()).totalDocs).toBe(totalDocs);

    // The missing file does not prevent saving: the block waits for it.
    const saved = await importAs("trainer", file);
    expect(saved).toMatchObject({ status: 200, answer: { saved: true } });
    const draft = await latest();
    expect(draft).toMatchObject({ title: "Un nouveau titre", _status: "draft" });
    const [, figure, missing] = draft.content.root.children as unknown as {
      fields: Record<string, unknown>;
    }[];
    expect(figure?.fields.file).toEqual(expect.any(Number));
    expect(missing?.fields).toMatchObject({ blockType: "figure", alt: "Absente" });
    expect((await versions()).totalDocs).toBe(totalDocs + 1);

    // What learners read has not moved, and an incomplete block cannot go online.
    expect(await live()).toEqual(before);
    const trainerStep = (kind: "submitted" | "resumed") =>
      payload.create({
        collection: "course-reviews",
        data: { course: ids.course, kind } as never,
        user: who.trainer,
        overrideAccess: false,
      });
    const { id: reviewRound } = await trainerStep("submitted");
    await expect(
      payload.update({
        collection: "courses",
        id: ids.course,
        data: { _status: "published", reviewRound },
        user: who.manager,
        overrideAccess: false,
      }),
    ).rejects.toThrow("Un nouveau titre");
    expect(await live()).toEqual(before);
    await trainerStep("resumed"); // the next tests import again
  });

  it("a refused file changes nothing and gives every line", async () => {
    const before = await latest();
    const { status, answer } = await importAs("manager", "<b>\n\n[a](javascript:alert(1))");
    expect(status).toBe(200);
    expect(answer).toMatchObject({
      accepted: false,
      saved: false,
      remarks: [{ line: 1 }, { line: 3 }],
    });
    expect((await importAs("manager", "a".repeat(MAX_MARKDOWN_BYTES + 1))).status).toBe(400);
    expect((await importAs("manager", new Uint8Array([0xff, 0xfe]))).status).toBe(400);
    // The opening and the closing tag of one line: said once.
    const twice = await importAs("manager", "Un <b>mot</b>.");
    expect(twice.answer.remarks).toHaveLength(1);

    const many = await importAs("manager", "<b>\n\n".repeat(200));
    expect(many.answer.remarks).toHaveLength(50);
    expect(many.answer.more).toBe(150);
    expect(await latest()).toEqual(before);
  });

  it("waits while somebody else has the lesson open", async () => {
    await payload.create({
      collection: "payload-locked-documents",
      data: {
        document: { relationTo: "lessons", value: ids.lesson },
        user: { relationTo: "users", value: who.manager.id },
      },
      ...system,
    });
    expect((await importAs("trainer", "Texte")).status).toBe(423);
    await payload.delete({
      collection: "payload-locked-documents",
      where: { "document.value": { equals: ids.lesson } },
      overrideAccess: true,
    });
    expect((await importAs("trainer", "Texte")).status).toBe(200);
  });

  it("the guide's example file is accepted as it is", async () => {
    const example = await readFile(path.resolve("../../docs/guides/exemple-lecon.md"), "utf8");
    const { answer } = await importAs("trainer", example, false);
    expect(answer.accepted).toBe(true);
    // Its image and its PDF, which this course does not have.
    expect(answer.remarks.map(({ message }) => message)).toEqual([
      expect.stringContaining("montage-led.png"),
      expect.stringContaining("fiche-montage.pdf"),
    ]);
  });
});

/** Folder names aside: the texts of an archive, by path. */
async function download(name: Who | null, course: number) {
  const response = await call(name, `courses/${course}/markdown`);
  const files =
    response.status === 200
      ? Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer()))).map(
          ([file, data]) => [file, strFromU8(data)] as const,
        )
      : [];
  return { status: response.status, headers: response.headers, files };
}

/** Blocks and texts, without the ids the import makes anew. */
const withoutIds = (content: Lesson["content"]) =>
  JSON.parse(
    JSON.stringify(content, (key, value: unknown) => (key === "id" ? undefined : value)),
  ) as unknown;

describe("export", () => {
  it("one course: the managers, and only what is online", async () => {
    for (const name of ["trainer", "volunteer", "learner", null] as const) {
      expect((await download(name, ids.course)).status, String(name)).toBe(404);
    }
    expect((await download("manager", ids.draftCourse)).status).toBe(404);

    const { status, headers, files } = await download("manager", ids.course);
    expect(status).toBe(200);
    expect(headers.get("cache-control")).toContain("no-store");
    expect(headers.get("content-disposition")).toMatch(/^attachment; filename="[a-z\d-]+\.zip"$/);
    expect(files.map(([file]) => file.replace(/^[^/]+\//, ""))).toEqual([
      "cours.md",
      "fichiers.json",
      "01-decouvrir-la-carte/01-faire-clignoter-une-led.md",
      "01-decouvrir-la-carte/02-lire-un-bouton.md",
      "02-aller-plus-loin/01-utiliser-une-interruption.md",
    ]);
    // The draft imported above stays out.
    const everything = files.map(([, text]) => text).join("\n");
    expect(everything).not.toContain("Un nouveau titre");
    // Nobody: the trainer of the course, its learner, the staff.
    for (const { email, name } of Object.values(who)) {
      expect(everything).not.toContain(email);
      if (name) {
        expect(everything).not.toContain(name);
      }
    }
    expect(everything).not.toMatch(/@/);
  });

  it("a lesson exported from the site, then imported, is the same", async () => {
    const online = await live();
    const { files } = await download("manager", ids.course);
    const [, markdown = ""] =
      files.find(([file]) => file.endsWith("faire-clignoter-une-led.md")) ?? [];
    expect(await importAs("trainer", markdown)).toMatchObject({
      status: 200,
      answer: { saved: true, remarks: [] },
    });
    const draft = await latest();
    expect(draft.title).toBe(online.title);
    expect(withoutIds(draft.content)).toEqual(withoutIds(online.content));
  });

  it("every day: written when something changed, a limited number kept, nothing else touched", async () => {
    const stored = new Map<string, Uint8Array>([["notes.txt", new Uint8Array()]]);
    const storage: ExportStorage = {
      list: () => Promise.resolve([...stored.keys()]),
      put: (name, data) => Promise.resolve(void stored.set(name, data)),
      remove: (name) => Promise.resolve(void stored.delete(name)),
    };
    const day = (index: number) => new Date(Date.UTC(2027, 0, 1 + index, 3));
    expect(await exportPublishedCourses(payload, { storage, now: day(0) })).toBe(1);
    const [first = ""] = [...stored.keys()].filter((name) => name.endsWith(".zip"));
    expect(first).toMatch(/^cours-20270101-030000-[\da-f]{12}\.zip$/);
    expect(await exportPublishedCourses(payload, { storage, now: day(1) })).toBe(0);
    expect(stored.size).toBe(2);

    // As many older ones as are kept: the oldest leaves, after the new one is written.
    stored.delete(first);
    const older = Array.from({ length: MAX_EXPORTS }, (_, index) => {
      const date = new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
      return `cours-${date.replaceAll("-", "")}-030000-0123456789ab.zip`;
    });
    older.forEach((name) => stored.set(name, new Uint8Array()));
    expect(await exportPublishedCourses(payload, { storage, now: day(2) })).toBe(1);
    const kept = [...stored.keys()];
    expect(kept).toHaveLength(MAX_EXPORTS + 1);
    expect(kept).toContain("notes.txt");
    expect(kept).not.toContain(older[0]);
    expect(kept).toContain(older[1]);
  });

  it("a storage out of order stops nothing and removes nothing", async () => {
    const removed: string[] = [];
    const storage: ExportStorage = {
      list: () => Promise.resolve([]),
      put: () => Promise.reject(new Error("disk full")),
      remove: (name) => Promise.resolve(void removed.push(name)),
    };
    await expect(exportPublishedCourses(payload, { storage })).resolves.toBe(0);
    await expect(exportPublishedCourses(payload, { storage: null })).resolves.toBe(0);
    expect(removed).toEqual([]);
  });
});

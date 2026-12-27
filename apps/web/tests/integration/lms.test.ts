import { readFile } from "node:fs/promises";

import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SEED_OUTSIDER, SEED_TRAINER_B, seedLms } from "../../scripts/lms-seed-data";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { completeLesson, findLessonFor } from "../../src/modules/lms/services/learning";
import { lessonFromMarkdown, lessonToMarkdown } from "../../src/modules/lms/services/markdown";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";

// Essai 5: the LMS rules against a real database. Every call acts for an account (overrideAccess: false).
type Acting = User & { collection: "users" };
type Who = "admin" | "manager" | "trainerA" | "trainerB" | "learner" | "outsider" | "volunteer";

let payload: Payload;
let markdown: string;
const who = {} as Record<Who, Acting>;
let ids: Required<Awaited<ReturnType<typeof seedLms>>>;

const as = (name: Who) => ({ user: who[name], overrideAccess: false, depth: 0 }) as const;

async function account(email: string): Promise<Acting> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  return { ...docs[0]!, collection: "users" };
}

/** What learners are served: the live row, never a draft version. */
const liveCourse = () =>
  payload.findByID({ collection: "courses", id: ids.courseA, depth: 0, overrideAccess: true });
const liveLesson = () =>
  payload.findByID({ collection: "lessons", id: ids.lessonA, depth: 0, overrideAccess: true });

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  markdown = await readFile("tests/fixtures/lecon-gpio.md", "utf8");
  ids = (await seedLms(payload, lessonFromMarkdown(payload, markdown).content)) as typeof ids;
  who.admin = await account(SEED_ADMIN.email);
  who.manager = await account(SEED_STAFF.upwilling.email);
  who.volunteer = await account(SEED_STAFF.careerboost.email);
  who.trainerA = await account(SEED_TRAINER.email);
  who.trainerB = await account(SEED_TRAINER_B.email);
  who.learner = await account(SEED_PUBLIC.email);
  who.outsider = await account(SEED_OUTSIDER.email);
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe("who sees what", () => {
  const COLLECTIONS = ["courses", "modules", "lessons", "course-files"] as const;

  it.each([
    ["manager", 2],
    ["trainerA", 1],
    ["trainerB", 1],
    ["learner", 1],
    ["outsider", 0],
    ["volunteer", 0],
  ] as const)("%s reads %i document(s) of each collection", async (name, expected) => {
    for (const collection of COLLECTIONS) {
      const live = await payload.count({ collection, ...as(name) }).catch(() => ({ totalDocs: 0 }));
      expect([collection, live.totalDocs]).toEqual([collection, expected]);
    }
  });

  it("refuses visitors", async () => {
    for (const collection of COLLECTIONS) {
      await expect(payload.find({ collection, overrideAccess: false })).rejects.toThrow();
    }
  });

  it("never shows a learner a draft version, even when asked for one", async () => {
    await payload.update({
      collection: "courses",
      id: ids.courseA,
      data: { reviewStatus: "draft", summary: "Secret de brouillon" },
      draft: true,
      ...as("trainerA"),
    });
    const { docs } = await payload.find({ collection: "courses", draft: true, ...as("learner") });
    expect(JSON.stringify(docs)).not.toContain("Secret de brouillon");
    await expect(
      payload.findVersions({ collection: "courses", ...as("learner") }),
    ).rejects.toThrow();
    const versions = await payload.findVersions({ collection: "courses", ...as("trainerB") });
    expect(versions.docs.map((version) => version.parent)).not.toContain(ids.courseA);
  });
});

describe("a trainer", () => {
  it("cannot read, change or delete another trainer's content", async () => {
    for (const [collection, id] of [
      ["courses", ids.courseB],
      ["modules", ids.moduleB],
      ["lessons", ids.lessonB],
      ["course-files", ids.fileB],
    ] as const) {
      await expect(payload.findByID({ collection, id, ...as("trainerA") })).rejects.toThrow();
      await expect(
        payload.update({ collection, id, data: {}, ...as("trainerA") }),
      ).rejects.toThrow();
      await expect(payload.delete({ collection, id, ...as("trainerA") })).rejects.toThrow();
    }
  });

  it("cannot put a module or lesson into another trainer's course", async () => {
    await expect(
      payload.create({
        collection: "modules",
        data: { title: "Intrus", course: ids.courseB, position: 9, tenant: 0 },
        ...as("trainerA"),
      }),
    ).rejects.toThrow(/attribué/);
    await expect(
      payload.update({
        collection: "lessons",
        id: ids.lessonA,
        data: { module: ids.moduleB },
        ...as("trainerA"),
      }),
    ).rejects.toThrow(/attribué/);
  });

  it("owns what they create, whatever trainer and site they send", async () => {
    const course = await payload.create({
      collection: "courses",
      data: { title: "Nouveau", trainer: who.trainerB.id, tenant: 9999, reviewStatus: "draft" },
      ...as("trainerA"),
    });
    expect(course.trainer).toBe(who.trainerA.id);
    expect(course.tenant).toBe((await liveCourse()).tenant);
    expect(course._status).toBe("draft");
    await payload.update({
      collection: "courses",
      id: course.id,
      data: { trainer: who.trainerB.id },
      ...as("trainerA"),
    });
    const after = await payload.findByID({
      collection: "courses",
      id: course.id,
      draft: true,
      ...as("admin"),
    });
    expect(after.trainer).toBe(who.trainerA.id);
  });

  it("cannot publish, approve or skip the review", async () => {
    await expect(
      payload.update({
        collection: "courses",
        id: ids.courseA,
        data: { _status: "published" },
        ...as("trainerA"),
      }),
    ).rejects.toThrow();
    await expect(
      payload.update({
        collection: "lessons",
        id: ids.lessonA,
        data: { _status: "published" },
        ...as("trainerA"),
      }),
    ).rejects.toThrow();
    await expect(
      payload.update({
        collection: "courses",
        id: ids.courseA,
        data: { reviewStatus: "approved" },
        ...as("trainerA"),
      }),
    ).rejects.toThrow(/relecture/);
    // Asking for a published course on creation gives a draft, not an error.
    const created = await payload.create({
      collection: "courses",
      data: { title: "Direct", _status: "published", reviewStatus: "draft", tenant: 0 },
      ...as("trainerA"),
    });
    expect(created._status).toBe("draft");
    await expect(
      payload.create({
        collection: "courses",
        data: { title: "Déjà validé", reviewStatus: "approved", tenant: 0 },
        ...as("trainerA"),
      }),
    ).rejects.toThrow(/relecture/);
  });

  it("cannot change or unpublish the live version by leaving out the draft flag", async () => {
    const before = await liveCourse();
    await payload.update({
      collection: "courses",
      id: ids.courseA,
      data: { title: "Direct en ligne" },
      ...as("trainerA"),
    });
    await payload.update({
      collection: "courses",
      id: ids.courseA,
      data: { _status: "draft" },
      ...as("trainerA"),
    });
    await payload.update({
      collection: "lessons",
      id: ids.lessonA,
      data: { title: "Direct en ligne" },
      ...as("trainerA"),
    });
    expect((await liveCourse()).title).toBe(before.title);
    expect((await liveCourse())._status).toBe("published");
    expect((await liveLesson()).title).not.toBe("Direct en ligne");
  });

  // The multi-tenant plugin's site selector reads this list on every admin page: a refusal breaks the admin.
  it("reads the academy in the site list, and only it", async () => {
    const { docs } = await payload.find({ collection: "tenants", ...as("trainerA") });
    expect(docs.map((site) => site.slug)).toEqual(["upwilling"]);
    await expect(payload.find({ collection: "tenants", ...as("learner") })).rejects.toThrow();
  });

  it("cannot enroll anyone", async () => {
    await expect(
      payload.create({
        collection: "enrollments",
        data: { user: who.trainerA.id, course: ids.courseB, status: "active", tenant: 0 },
        ...as("trainerA"),
      }),
    ).rejects.toThrow();
  });
});

describe("the review of a new version of a published course", () => {
  const review = (name: Who, data: Record<string, unknown>) =>
    payload.update({ collection: "courses", id: ids.courseA, data, ...as(name) });

  it("goes through submit, changes requested, approve and publish; learners keep the old version until then", async () => {
    const oldTitle = (await liveLesson()).title;
    await payload.update({
      collection: "lessons",
      id: ids.lessonA,
      data: { title: "Version 2" },
      ...as("trainerA"),
    });
    await review("trainerA", { reviewStatus: "submitted" });

    // Locked while under review.
    await expect(
      payload.update({
        collection: "lessons",
        id: ids.lessonA,
        data: { title: "Trop tard" },
        ...as("trainerA"),
      }),
    ).rejects.toThrow(/brouillon/);

    await expect(review("manager", { reviewStatus: "changesRequested" })).rejects.toThrow(
      /commentaire/,
    );
    // « Enregistrer le brouillon » in the admin.
    await payload.update({
      collection: "courses",
      id: ids.courseA,
      data: { reviewStatus: "changesRequested", reviewNote: "Précisez l'étape 2." },
      draft: true,
      ...as("manager"),
    });
    expect((await liveLesson()).title).toBe(oldTitle);
  });

  it("keeps the course online when the manager asks for changes", async () => {
    expect((await liveCourse())._status).toBe("published");
  });

  it("then publishes the course with its lessons", async () => {
    await review("trainerA", { reviewStatus: "submitted" });
    await expect(review("manager", { _status: "published" })).rejects.toThrow(/validé/);
    await payload.update({
      collection: "courses",
      id: ids.courseA,
      data: { reviewStatus: "approved" },
      draft: true,
      ...as("manager"),
    });
    await review("manager", { _status: "published" });
    expect((await liveLesson()).title).toBe("Version 2");
    expect((await findLessonFor(payload, who.learner, ids.lessonA))?.title).toBe("Version 2");
  });
});

describe("a learner", () => {
  it("reads the lesson and its file only while enrolled", async () => {
    const read = () => findLessonFor(payload, who.learner, ids.lessonA);
    const file = () =>
      payload.findByID({
        collection: "course-files",
        id: ids.fileA,
        disableErrors: true,
        ...as("learner"),
      });
    const enrollment = async (data: Record<string, unknown>) => {
      await payload.update({
        collection: "enrollments",
        where: { user: { equals: who.learner.id } },
        data,
        overrideAccess: true,
      });
    };
    expect(await read()).not.toBeNull();
    expect(await file()).not.toBeNull();
    await enrollment({ status: "revoked" });
    expect([await read(), await file()]).toEqual([null, null]);
    await enrollment({ status: "active", expiresAt: "2020-01-01T00:00:00.000Z" });
    expect([await read(), await file()]).toEqual([null, null]);
    await enrollment({ expiresAt: null });
    expect(await read()).not.toBeNull();
    expect(await findLessonFor(payload, who.outsider, ids.lessonA)).toBeNull();
    expect(await findLessonFor(payload, who.learner, ids.lessonB)).toBeNull();
  });

  it("records a finished lesson once, even with simultaneous clicks", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => completeLesson(payload, who.learner, ids.lessonA)),
    );
    expect(results).toEqual([true, true, true, true, true]);
    const mine = await payload.find({ collection: "progress", ...as("learner") });
    expect(mine.totalDocs).toBe(1);
    expect(await completeLesson(payload, who.outsider, ids.lessonA)).toBe(false);
    expect((await payload.find({ collection: "progress", ...as("outsider") })).totalDocs).toBe(0);
  });
});

describe("Markdown", () => {
  it("imports the synthetic lesson with its blocks", () => {
    const { title, content, warnings } = lessonFromMarkdown(payload, markdown);
    expect(title).toBe("Faire clignoter une LED avec un GPIO");
    expect(warnings).toEqual([]);
    const nodes = content.root.children as { type: string; fields?: Record<string, unknown> }[];
    const blocks = nodes.filter((node) => node.type === "block").map((node) => node.fields);
    expect(blocks.map((fields) => fields?.blockType)).toEqual([
      "callout",
      "code",
      "callout",
      "callout",
      "vlab",
    ]);
    expect(blocks[1]).toMatchObject({ language: "c", filename: "main.c" });
    expect(blocks[1]?.code).toContain("    while (1) {\n        PORTA->OUT ^= (1u << 5);");
  });

  it("gives the same text after export and a second import", () => {
    const first = lessonToMarkdown(payload, lessonFromMarkdown(payload, markdown));
    const second = lessonToMarkdown(payload, lessonFromMarkdown(payload, first));
    expect(second).toBe(first);
    expect(first.trim()).toMatchInlineSnapshot(`
      "# Faire clignoter une LED avec un GPIO

      Dans cette leçon, vous configurez une **broche GPIO** en sortie, puis vous faites clignoter une LED. Comptez environ *20 minutes*.

      ## Ce que vous allez apprendre

      - Activer l'horloge d'un port GPIO
      - Configurer une broche en sortie
      - Écrire une boucle avec une temporisation

      <callout kind="info">
        Les exemples utilisent une carte fictive, la « Démo-32 ». Les noms de registres sont inventés pour cet exercice.
      </callout>

      ## Le programme

      Ouvrez le fichier \`main.c\` et remplacez son contenu :

      \`\`\`c title="main.c"
      #include "demo32.h"

      int main(void) {
          CLOCK->ENABLE |= (1u << 0);   /* port A */
          PORTA->MODE |= (1u << 5);     /* broche 5 en sortie */

          while (1) {
              PORTA->OUT ^= (1u << 5);
              delay_ms(500);
          }
      }
      \`\`\`

      ### Étapes

      1. Compilez le projet
      2. Chargez le programme sur la carte
      3. Observez la LED

      <callout kind="warning">
        Débranchez la carte avant de modifier le câblage.
      </callout>

      <callout kind="tip">
        Si la LED reste éteinte, vérifiez d'abord que l'horloge du port est activée.
      </callout>

      > Une LED a toujours besoin d'une résistance en série.

      Pour aller plus loin, consultez la [documentation d'exemple](https://example.com/gpio).

      <vlab title="Essayer sur une carte à distance"/>"
    `);
  });

  it("reports what it cannot import", () => {
    const text = "# T\n\n![Schéma](a.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n#### Petit titre";
    expect(lessonFromMarkdown(payload, text).warnings).toHaveLength(3);
  });
});

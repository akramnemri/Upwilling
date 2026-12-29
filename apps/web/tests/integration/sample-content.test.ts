import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SAMPLE_ITEMS } from "../../src/sample-content/items";
import {
  addSampleContent,
  removeSampleContent,
  type SampleOutcome,
} from "../../src/sample-content/loader";
import config from "../../src/payload.config";

// The sample content (docs/runbooks/sample-content.md) on a database with migrations only, as recette is. The tests follow
// one another: added, added again, changed by people, removed.
const TODAY = new Date("2027-01-06T10:00:00Z");
const system = { overrideAccess: true, depth: 0 } as const;
const COLLECTIONS = [
  "media",
  "pages",
  "news",
  "navigation",
  "trainings",
  "public-sessions",
  "membership-plans",
  "courses",
  "modules",
  "lessons",
  "course-files",
] as const;
const NEVER = [
  "users",
  "trainer-profiles",
  "enrollments",
  "memberships",
  "seat-reservations",
  "company-orders",
] as const;

let payload: Payload;
let academy: number;

const counts = async (collections: readonly (typeof COLLECTIONS | typeof NEVER)[number][]) =>
  Object.fromEntries(
    await Promise.all(
      collections.map(async (collection) => [
        collection,
        (await payload.count({ collection, overrideAccess: true })).totalDocs,
      ]),
    ),
  ) as Record<string, number>;

const bySlug = async <C extends "pages" | "news" | "trainings">(collection: C, slug: string) => {
  const { docs } = await payload.find({
    collection,
    where: { and: [{ slug: { equals: slug } }, { tenant: { equals: academy } }] },
    ...system,
  });
  return docs[0];
};
const labels = (outcomes: SampleOutcome[], result: string): string[] =>
  outcomes.filter((outcome) => outcome.result.includes(result)).map(({ label }) => label);

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  const { docs } = await payload.find({
    collection: "tenants",
    where: { slug: { equals: "upwilling" } },
    ...system,
  });
  academy = docs[0]?.id ?? 0;
  // Written by a person before the command ever ran.
  await payload.create({
    collection: "pages",
    data: { title: "Écrite à la main", slug: "a-propos", tenant: academy, _status: "published" },
    ...system,
  });
});

afterAll(async () => {
  await payload.destroy();
});

describe("sample content", () => {
  it("adds everything but what a person already wrote, and no personal data", async () => {
    const before = await counts(NEVER);
    const report = await addSampleContent(payload, SAMPLE_ITEMS, TODAY);

    expect(report.left).toEqual([
      {
        label: expect.stringContaining("À propos") as string,
        result: expect.stringContaining("existe déjà") as string,
      },
    ]);
    expect(report.done).toHaveLength(SAMPLE_ITEMS.length - 1);
    expect((await bySlug("pages", "a-propos"))?.title).toBe("Écrite à la main");
    expect(await counts(NEVER)).toEqual(before);
  });

  it("publishes it, with sessions to come", async () => {
    for (const collection of [
      "pages",
      "news",
      "trainings",
      "courses",
      "modules",
      "lessons",
    ] as const) {
      const { totalDocs } = await payload.count({
        collection,
        where: { _status: { not_equals: "published" } },
        overrideAccess: true,
      });
      expect(totalDocs, collection).toBe(0);
    }
    const sessions = await payload.find({
      collection: "public-sessions",
      pagination: false,
      ...system,
    });
    expect(sessions.docs.length).toBeGreaterThan(0);
    for (const { startsAt, status } of sessions.docs) {
      expect(status).toBe("open");
      expect(new Date(startsAt).getTime()).toBeGreaterThan(TODAY.getTime());
    }
  });

  it("switches nothing on", async () => {
    const { docs } = await payload.find({ collection: "site-settings", ...system });
    for (const { features } of docs) {
      expect(features).toMatchObject({
        membership: false,
        donations: false,
        companyOrders: false,
        bankTransfers: false,
        onlineCourses: false,
      });
    }
  });

  it("adds nothing twice", async () => {
    const before = await counts(COLLECTIONS);
    const report = await addSampleContent(payload, SAMPLE_ITEMS, TODAY);
    expect(report.done).toEqual([]);
    expect(await counts(COLLECTIONS)).toEqual(before);
  });

  it("does not bring back what a person deleted", async () => {
    const article = await bySlug("news", "choisir-sa-premiere-carte");
    await payload.delete({ collection: "news", id: article?.id ?? 0, ...system });
    const report = await addSampleContent(payload, SAMPLE_ITEMS, TODAY);
    expect(report.done).toEqual([]);
    expect(labels(report.left, "supprimé par une personne")).toHaveLength(1);
  });

  it("removes only what is unchanged and used by nothing else", async () => {
    // A published change, a draft on top of a published article, and a person's page that shows one of our images.
    const training = await bySlug("trainings", "temps-reel-freertos");
    await payload.update({
      collection: "trainings",
      id: training?.id ?? 0,
      data: { title: "Temps réel, version de l’équipe" },
      ...system,
    });
    const article = await bySlug("news", "yocto-ou-buildroot");
    await payload.update({
      collection: "news",
      id: article?.id ?? 0,
      data: { title: "Brouillon d’une personne" },
      draft: true,
      ...system,
    });
    const board = await payload.find({
      collection: "media",
      where: { alt: { contains: "son processeur au centre" } },
      ...system,
    });
    await payload.create({
      collection: "pages",
      data: {
        title: "Page d’une personne",
        slug: "page-d-une-personne",
        layout: [
          { blockType: "hero", title: "Titre", lead: "Texte", image: board.docs[0]?.id ?? 0 },
        ],
        tenant: academy,
        _status: "published",
      },
      ...system,
    });
    expect(board.docs).toHaveLength(1);
    // A training of ours that a person's own session uses.
    const linux = await bySlug("trainings", "linux-embarque-prise-en-main");
    await payload.create({
      collection: "public-sessions",
      data: {
        status: "draft",
        training: linux?.id ?? 0,
        startsAt: "2027-05-03T07:00:00.000Z",
        startsAt_tz: "Europe/Paris",
        endsAt: "2027-05-05T15:00:00.000Z",
        endsAt_tz: "Europe/Paris",
        location: "Ailleurs",
        capacity: 4,
        tenant: academy,
      },
      ...system,
    });

    const report = await removeSampleContent(payload, SAMPLE_ITEMS);

    expect(labels(report.left, "modifié").toSorted()).toEqual([
      expect.stringContaining("Yocto ou Buildroot"),
      expect.stringContaining("Temps réel avec FreeRTOS"),
    ]);
    // The article kept its image, and so did the person's page.
    expect(labels(report.left, "utilisé").toSorted()).toEqual([
      expect.stringContaining("Linux embarqué : prise en main"),
      "Image « academie-carte »",
      "Image « academie-couches »",
    ]);
    expect(report.left).toHaveLength(5);
    expect(await counts(COLLECTIONS)).toEqual({
      media: 2,
      pages: 2,
      news: 1,
      navigation: 0,
      trainings: 2,
      "public-sessions": 1,
      "membership-plans": 0,
      courses: 0,
      modules: 0,
      lessons: 0,
      "course-files": 0,
    });
  });

  it("keeps the whole course as soon as a person touched one lesson", async () => {
    await addSampleContent(payload, SAMPLE_ITEMS, TODAY);
    const before = await counts(["courses", "modules", "lessons", "course-files"]);
    expect(before.lessons).toBe(9);
    const { docs } = await payload.find({ collection: "lessons", limit: 1, ...system });
    await payload.update({
      collection: "lessons",
      id: docs[0]?.id ?? 0,
      data: { title: "Leçon reprise par une personne" },
      draft: true,
      ...system,
    });
    const report = await removeSampleContent(payload, SAMPLE_ITEMS);
    expect(labels(report.left, "modifié")).toContain(
      "Cours en ligne « Premiers pas avec Linux embarqué »",
    );
    expect(await counts(["courses", "modules", "lessons", "course-files"])).toEqual(before);
  });
});

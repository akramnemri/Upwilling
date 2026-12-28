import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SEED_TRAINERS, SEED_TRAININGS, seedText } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { NO_FILTERS, type CatalogFilters } from "../../src/modules/catalog";
import { OTHER_SITE_MESSAGE } from "../../src/modules/catalog/access";
import {
  countPublishedTrainings,
  findPublishedTrainer,
  findPublishedTraining,
  findPublishedTrainings,
  TRAININGS_PER_PAGE,
} from "../../src/modules/catalog/server";
import config from "../../src/payload.config";
import type { Training, User } from "../../src/payload-types";

// Training catalogue (Task 6.1; AC-01, AC-02, AC-22): what visitors can find, what staff may publish, and who may
// touch it. The academy owns it alone: the association's staff and hosts get nothing. The acting calls pass
// overrideAccess false and the user, as the app does.
type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };
const COLLECTIONS = ["trainings", "trainer-profiles"] as const;

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const staff = {} as Record<Site, ActingUser>;
let superAdmin: ActingUser;
let trainerAccount: ActingUser;
let publicAccount: ActingUser;

const asUser = (user?: ActingUser) =>
  user === undefined ? { overrideAccess: false } : { user, overrideAccess: false };

async function actingUser(email: string): Promise<ActingUser> {
  const found = (
    await payload.find({
      collection: "users",
      where: { email: { equals: email } },
      depth: 0,
      overrideAccess: true,
    })
  ).docs[0];
  if (found === undefined) {
    throw new Error(`seed user ${email} is missing`);
  }
  return { ...found, collection: "users" };
}

/** Everything a publishable training needs; each test changes what it is about. */
const trainingData = (slug: string, changes: Partial<Training> = {}) => ({
  title: `Test ${slug}`,
  slug,
  summary: "Formation de test.",
  theme: "realTime" as const,
  level: "beginner" as const,
  format: "remote" as const,
  durationHours: 7,
  onQuote: false,
  priceExclTaxCents: 10_000,
  objectives: seedText(["Objectif de test."]),
  programme: seedText(["Programme de test."]),
  prerequisites: seedText(["Aucun."]),
  tenant: tenantId.upwilling,
  _status: "published" as const,
  ...changes,
});

const profileData = (slug: string, tenant: number) => ({
  name: `Test ${slug}`,
  slug,
  headline: "Profil de test",
  bio: seedText(["Présentation de test."]),
  tenant,
});

async function idOf(collection: (typeof COLLECTIONS)[number], slug: string): Promise<number> {
  const found = await payload.find({
    collection,
    where: { slug: { equals: slug } },
    depth: 0,
    overrideAccess: true,
  });
  return found.docs[0]?.id ?? Number.NaN;
}

const PUBLISHED_SEEDS = SEED_TRAININGS.filter((training) => training.status === "published");
const DRAFT_SEED = SEED_TRAININGS.find((training) => training.status === "draft");

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const tenant of tenants.docs) {
    tenantId[tenant.slug] = tenant.id;
  }
  superAdmin = await actingUser(SEED_ADMIN.email);
  trainerAccount = await actingUser(SEED_TRAINER.email);
  publicAccount = await actingUser(SEED_PUBLIC.email);
  staff.upwilling = await actingUser(SEED_STAFF.upwilling.email);
  staff.careerboost = await actingUser(SEED_STAFF.careerboost.email);
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe("catalogue filters", () => {
  const slugsFor = async (filters: Partial<CatalogFilters>) =>
    (await findPublishedTrainings("upwilling", { ...NO_FILTERS, ...filters }, 1))
      .map((training) => training.slug)
      .sort();

  it.each<[string, Partial<CatalogFilters>]>([
    ["theme", { theme: "embeddedLinux" }],
    ["level", { level: "beginner" }],
    ["format", { format: "remote" }],
    ["theme and level", { theme: "embeddedLinux", level: "advanced" }],
    ["level and format", { level: "beginner", format: "remote" }],
    ["all three", { theme: "buildSystems", level: "advanced", format: "onSite" }],
  ])("by %s: exactly the published trainings that match", async (_label, filters) => {
    const expected = PUBLISHED_SEEDS.filter((training) =>
      (Object.keys(filters) as (keyof CatalogFilters)[]).every(
        (name) => training[name] === filters[name],
      ),
    ).map((training) => training.slug);
    expect(expected.length).toBeGreaterThan(0);
    expect(await slugsFor(filters)).toEqual([...expected].sort());
    expect(await countPublishedTrainings("upwilling", { ...NO_FILTERS, ...filters })).toBe(
      expected.length,
    );
  });

  it("finds nothing for a combination without a published training (only a draft matches)", async () => {
    const filters = { theme: "realTime", level: "advanced", format: "hybrid" } as const;
    expect(DRAFT_SEED).toMatchObject(filters);
    expect(await slugsFor(filters)).toEqual([]);
    expect(await countPublishedTrainings("upwilling", filters)).toBe(0);
  });
});

describe("catalogue pages", () => {
  it("cover every published training once, by title", async () => {
    const pages = await Promise.all(
      [1, 2, 3].map((page) => findPublishedTrainings("upwilling", NO_FILTERS, page)),
    );
    expect(pages.map((page) => page.length)).toEqual([
      TRAININGS_PER_PAGE,
      PUBLISHED_SEEDS.length - TRAININGS_PER_PAGE,
      0,
    ]);
    const slugs = pages.flat().map((training) => training.slug);
    expect([...slugs].sort()).toEqual(PUBLISHED_SEEDS.map((training) => training.slug).sort());

    const inOrder = await payload.find({
      collection: "trainings",
      where: { _status: { equals: "published" } },
      sort: ["title", "id"],
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });
    expect(slugs).toEqual(inOrder.docs.map((training) => training.slug));
  });

  it("keep a stable order between trainings with the same title", async () => {
    const ids: number[] = [];
    for (const slug of ["meme-titre-1", "meme-titre-2", "meme-titre-3"]) {
      const created = await payload.create({
        collection: "trainings",
        data: trainingData(slug, { title: "AAA même titre" }),
        overrideAccess: true, // test setup
      });
      ids.push(created.id);
    }
    const first = await findPublishedTrainings("upwilling", NO_FILTERS, 1);
    expect(first.slice(0, 3).map((training) => training.slug)).toEqual([
      "meme-titre-1",
      "meme-titre-2",
      "meme-titre-3",
    ]);
    await payload.delete({
      collection: "trainings",
      where: { id: { in: ids } },
      overrideAccess: true,
    });
  });
});

describe("training page", () => {
  it("gives the published training with its published trainer", async () => {
    const training = await findPublishedTraining("upwilling", "linux-embarque-bases");
    expect(training).toMatchObject({
      durationHours: 21,
      price: { kind: "fixed", exclTaxCents: 180_000 },
      trainer: { slug: SEED_TRAINERS.camille.slug, name: SEED_TRAINERS.camille.name },
    });
  });

  it("says « sur devis » without an amount", async () => {
    const training = await findPublishedTraining("upwilling", "yocto-avance");
    expect(training?.price).toEqual({ kind: "onQuote" });
  });

  it("returns nothing for a draft, an unknown or a malformed address", async () => {
    for (const slug of [DRAFT_SEED?.slug ?? "", "formation-inexistante", "../linux", ""]) {
      expect(await findPublishedTraining("upwilling", slug)).toBeNull();
    }
  });

  it("keeps showing the published version while a new draft is being written", async () => {
    const id = await idOf("trainings", "yocto-avance");
    await payload.update({
      collection: "trainings",
      id,
      data: { title: "Titre en préparation" },
      draft: true,
      ...asUser(staff.upwilling),
    });
    const training = await findPublishedTraining("upwilling", "yocto-avance");
    expect(training?.title).toBe("Yocto avancé (démonstration)");
  });
});

describe("price rule on save", () => {
  const publish = (changes: Partial<Training>) =>
    payload.create({
      collection: "trainings",
      data: trainingData("regle-de-prix", changes),
      depth: 0,
      ...asUser(staff.upwilling),
    });

  it("refuses to publish with both a price and « sur devis », or with neither", async () => {
    await expect(publish({ onQuote: true, priceExclTaxCents: 10_000 })).rejects.toThrow();
    await expect(publish({ onQuote: false, priceExclTaxCents: null })).rejects.toThrow();
    await expect(publish({ priceExclTaxCents: 99.5 })).rejects.toThrow();
    await expect(publish({ priceExclTaxCents: -100 })).rejects.toThrow();
  });

  it("checks the whole training when only one of the two changes", async () => {
    const training = await publish({});
    const change = (data: Partial<Training>) =>
      payload.update({
        collection: "trainings",
        id: training.id,
        data: { ...data, _status: "published" },
        depth: 0,
        ...asUser(staff.upwilling),
      });
    await expect(change({ onQuote: true })).rejects.toThrow();
    const onQuote = await change({ onQuote: true, priceExclTaxCents: null });
    expect(onQuote.priceExclTaxCents).toBeNull();
    await expect(change({ onQuote: false })).rejects.toThrow();
    await payload.delete({
      collection: "trainings",
      id: training.id,
      ...asUser(staff.upwilling),
    });
  });
});

describe("trainer profiles", () => {
  const PUBLIC_KEYS = ["bio", "expertise", "headline", "name", "slug", "trainings"];

  it("show the public fields and the published trainings only", async () => {
    const trainer = await findPublishedTrainer("upwilling", SEED_TRAINERS.alex.slug);
    expect(Object.keys(trainer ?? {}).sort()).toEqual(PUBLIC_KEYS);
    expect(trainer?.trainings.map((training) => training.slug).sort()).toEqual(
      PUBLISHED_SEEDS.filter((training) => training.trainer === "alex")
        .map((training) => training.slug)
        .sort(),
    );
  });

  it("have no field for a contact detail or a login account", () => {
    const fields = payload.collections["trainer-profiles"].config.flattenedFields;
    expect(fields.map((field) => field.name).sort()).toEqual([
      "_status",
      "bio",
      "createdAt",
      "expertise",
      "headline",
      "name",
      "slug",
      "tenant",
      "updatedAt",
    ]);
    expect(fields.some((field) => "relationTo" in field && field.relationTo === "users")).toBe(
      false,
    );
  });

  it("stay private until staff publish them, even from a published training", async () => {
    const { slug, name } = SEED_TRAINERS.dominique;
    expect(await findPublishedTrainer("upwilling", slug)).toBeNull();
    const training = await findPublishedTraining("upwilling", "linux-embarque-demarrage");
    expect(training).not.toBeNull();
    expect(training?.trainer).toBeNull();

    // The same through the public API of the admin host, which can follow relationships.
    for (const user of [undefined, trainerAccount, publicAccount]) {
      const profiles = await payload.find({
        collection: "trainer-profiles",
        depth: 2,
        ...asUser(user),
      });
      const trainings = await payload.find({
        collection: "trainings",
        depth: 2,
        pagination: false,
        ...asUser(user),
      });
      expect(profiles.totalDocs).toBe(2);
      expect(trainings.totalDocs).toBe(PUBLISHED_SEEDS.length);
      expect(JSON.stringify([profiles.docs, trainings.docs])).not.toContain(name);
      expect(JSON.stringify([profiles.docs, trainings.docs])).not.toContain("@example.test");
    }
  });

  it("are created as drafts: publishing is a separate, explicit step", async () => {
    const profile = await payload.create({
      collection: "trainer-profiles",
      data: profileData("nouveau-profil", tenantId.upwilling),
      depth: 0,
      ...asUser(staff.upwilling),
    });
    expect(profile._status).toBe("draft");
    expect(await findPublishedTrainer("upwilling", "nouveau-profil")).toBeNull();

    await payload.update({
      collection: "trainer-profiles",
      id: profile.id,
      data: { _status: "published" },
      ...asUser(staff.upwilling),
    });
    expect((await findPublishedTrainer("upwilling", "nouveau-profil"))?.name).toBe(profile.name);

    // Withdrawn: gone from the site at once.
    await payload.update({
      collection: "trainer-profiles",
      id: profile.id,
      data: { _status: "draft" },
      ...asUser(staff.upwilling),
    });
    expect(await findPublishedTrainer("upwilling", "nouveau-profil")).toBeNull();
    await payload.delete({
      collection: "trainer-profiles",
      id: profile.id,
      ...asUser(staff.upwilling),
    });
  });
});

describe("the association has no catalogue", () => {
  it("shows nothing on its host", async () => {
    expect(await findPublishedTrainings("careerboost", NO_FILTERS, 1)).toEqual([]);
    expect(await countPublishedTrainings("careerboost", NO_FILTERS)).toBe(0);
    expect(await findPublishedTraining("careerboost", "linux-embarque-bases")).toBeNull();
    expect(await findPublishedTrainer("careerboost", SEED_TRAINERS.camille.slug)).toBeNull();
  });

  it.each(COLLECTIONS)("refuses its staff everything on %s", async (collection) => {
    const slug = collection === "trainings" ? "linux-embarque-bases" : SEED_TRAINERS.camille.slug;
    const id = await idOf(collection, slug);
    const user = asUser(staff.careerboost);
    // A refused read also removes the collection from the admin menu.
    await expect(payload.find({ collection, ...user })).rejects.toMatchObject({ status: 403 });
    await expect(payload.findByID({ collection, id, ...user })).rejects.toThrow();
    await expect(payload.findVersions({ collection, ...user })).rejects.toThrow();
    await expect(
      payload.update({ collection, id, data: { slug: "intrusion" }, ...user }),
    ).rejects.toThrow();
    await expect(payload.delete({ collection, id, ...user })).rejects.toThrow();
    for (const tenant of [tenantId.upwilling, tenantId.careerboost]) {
      await expect(
        collection === "trainings"
          ? payload.create({ collection, data: trainingData("intrusion", { tenant }), ...user })
          : payload.create({ collection, data: profileData("intrusion", tenant), ...user }),
      ).rejects.toMatchObject({ status: 403 });
    }
  });

  it("cannot receive a training or a profile, even from a super admin", async () => {
    await expect(
      payload.create({
        collection: "trainings",
        data: trainingData("mauvais-site", { tenant: tenantId.careerboost }),
        ...asUser(superAdmin),
      }),
    ).rejects.toThrow(OTHER_SITE_MESSAGE);
    await expect(
      payload.create({
        collection: "trainer-profiles",
        data: profileData("mauvais-site", tenantId.careerboost),
        ...asUser(superAdmin),
      }),
    ).rejects.toThrow(OTHER_SITE_MESSAGE);
    await expect(
      payload.update({
        collection: "trainings",
        id: await idOf("trainings", "linux-embarque-bases"),
        data: { tenant: tenantId.careerboost },
        ...asUser(superAdmin),
      }),
    ).rejects.toThrow(OTHER_SITE_MESSAGE);
  });
});

describe("roles on the academy's catalogue", () => {
  it("staff read drafts and write; only managers delete", async () => {
    const editor: ActingUser = {
      ...staff.upwilling,
      tenants: [{ tenant: tenantId.upwilling, role: "editor" }],
    };
    const drafts = await payload.find({
      collection: "trainings",
      where: { slug: { equals: DRAFT_SEED?.slug } },
      ...asUser(editor),
    });
    expect(drafts.totalDocs).toBe(1);
    const training = await payload.create({
      collection: "trainings",
      data: trainingData("par-un-redacteur"),
      depth: 0,
      ...asUser(editor),
    });
    await expect(
      payload.delete({ collection: "trainings", id: training.id, ...asUser(editor) }),
    ).rejects.toMatchObject({ status: 403 });
    await payload.delete({
      collection: "trainings",
      id: training.id,
      ...asUser(staff.upwilling),
    });
  });

  it("an association manager who only edits the academy may not delete there", async () => {
    const both: ActingUser = {
      ...staff.upwilling,
      tenants: [
        { tenant: tenantId.upwilling, role: "editor" },
        { tenant: tenantId.careerboost, role: "manager" },
      ],
    };
    await expect(
      payload.delete({
        collection: "trainings",
        id: await idOf("trainings", "linux-embarque-bases"),
        ...asUser(both),
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it.each([
    ["visitor", () => undefined],
    ["trainer account", () => trainerAccount],
    ["public account", () => publicAccount],
  ])("a %s writes nothing and reads no draft history", async (_label, who) => {
    const user = asUser(who());
    const id = await idOf("trainings", "linux-embarque-bases");
    await expect(
      payload.create({ collection: "trainings", data: trainingData("intrusion"), ...user }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      payload.update({ collection: "trainings", id, data: { title: "Modifié" }, ...user }),
    ).rejects.toThrow();
    await expect(payload.delete({ collection: "trainings", id, ...user })).rejects.toThrow();
    for (const collection of COLLECTIONS) {
      await expect(payload.findVersions({ collection, ...user })).rejects.toThrow();
    }
  });

  it("the collections are hidden from trainers in the admin menu", () => {
    for (const collection of COLLECTIONS) {
      const { hidden } = payload.collections[collection].config.admin;
      expect(typeof hidden === "function" && hidden({ user: trainerAccount } as never)).toBe(true);
    }
  });
});

describe("cache refresh after an edit", () => {
  it("queues the training or profile concerned, for the academy only", async () => {
    await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
    await payload.update({
      collection: "trainings",
      id: await idOf("trainings", "temps-reel-rtos"),
      data: { durationHours: 14, _status: "published" },
      ...asUser(staff.upwilling),
    });
    await payload.update({
      collection: "trainer-profiles",
      id: await idOf("trainer-profiles", SEED_TRAINERS.alex.slug),
      data: { _status: "draft" },
      ...asUser(staff.upwilling),
    });
    const jobs = await payload.find({
      collection: "payload-jobs",
      sort: "createdAt",
      depth: 0,
      overrideAccess: true,
    });
    expect(
      jobs.docs.map((job) => {
        const { site, tags } = job.input as { site: string; tags: string[] };
        return { site, tags: [...tags].sort() };
      }),
    ).toEqual([
      { site: "upwilling", tags: ["upwilling:trainings:*", "upwilling:trainings:temps-reel-rtos"] },
      {
        site: "upwilling",
        tags: ["upwilling:trainer-profiles:*", "upwilling:trainer-profiles:alex-specimen"],
      },
    ]);
  });

  it("withdraws a training or a trainer at once, even with a pending draft", async () => {
    const training = await payload.create({
      collection: "trainings",
      data: trainingData("retrait-avec-brouillon"),
      ...asUser(staff.upwilling),
    });
    const trainer = await payload.create({
      collection: "trainer-profiles",
      data: { ...profileData("retrait-profil", tenantId.upwilling), _status: "published" },
      ...asUser(staff.upwilling),
    });
    for (const [collection, id, slug] of [
      ["trainings", training.id, training.slug],
      ["trainer-profiles", trainer.id, trainer.slug],
    ] as const) {
      const target = { collection, id, ...asUser(staff.upwilling) };
      await payload.update({ ...target, data: { _status: "draft" }, draft: true });
      await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
      await payload.update({ ...target, data: { _status: "draft" } });
      const jobs = await payload.find({
        collection: "payload-jobs",
        depth: 0,
        overrideAccess: true,
      });
      expect(jobs.docs.map((job) => (job.input as { tags: string[] }).tags)).toEqual([
        [`upwilling:${collection}:${slug}`, `upwilling:${collection}:*`],
      ]);
    }
  });
});

import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SEED_PAGE_SLUG, SEED_PAGES, SEED_STAFF, seed } from "../../scripts/seed-data";
import { findPublishedPage } from "../../src/modules/content/server";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";

// Tenant isolation (01_ARCHITECTURE.md §6, Task 3.2): for every tenant-scoped collection, reading, creating,
// updating and deleting across tenants must fail, as staff of the other site and as a visitor. Every call acts
// for a request: overrideAccess false and the acting user, as the app does.
type Site = "upwilling" | "careerboost";
const SITES: readonly Site[] = ["upwilling", "careerboost"];
const other = (site: Site): Site => (site === "upwilling" ? "careerboost" : "upwilling");

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const staff = {} as Record<Site, User & { collection: "users" }>;
const pageId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);

  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const tenant of tenants.docs) {
    tenantId[tenant.slug] = tenant.id;
  }
  for (const site of SITES) {
    const user = await payload.find({
      collection: "users",
      where: { email: { equals: SEED_STAFF[site].email } },
      depth: 0,
      overrideAccess: true,
    });
    const found = user.docs[0];
    if (found === undefined) {
      throw new Error(`seed user for ${site} is missing`);
    }
    // The shape Payload gives req.user: the document plus its collection.
    staff[site] = { ...found, collection: "users" };
    const page = await payload.find({
      collection: "pages",
      where: { tenant: { equals: tenantId[site] } },
      depth: 0,
      overrideAccess: true,
    });
    const settings = await payload.find({
      collection: "site-settings",
      where: { tenant: { equals: tenantId[site] } },
      depth: 0,
      overrideAccess: true,
    });
    pageId[site] = page.docs[0]?.id ?? Number.NaN;
    settingsId[site] = settings.docs[0]?.id ?? Number.NaN;
  }
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe.each(SITES)("staff of %s", (site) => {
  const foreign = () => other(site);

  it("reads only its own site's pages and settings", async () => {
    for (const collection of ["pages", "site-settings"] as const) {
      const result = await payload.find({
        collection,
        user: staff[site],
        overrideAccess: false,
        depth: 0,
      });
      expect(result.docs.length).toBeGreaterThan(0);
      expect(result.docs.map((doc) => doc.tenant)).toEqual(result.docs.map(() => tenantId[site]));
    }
  });

  it("cannot read the other site's page or settings by id", async () => {
    await expect(
      payload.findByID({
        collection: "pages",
        id: pageId[foreign()],
        user: staff[site],
        overrideAccess: false,
      }),
    ).rejects.toThrow();
    await expect(
      payload.findByID({
        collection: "site-settings",
        id: settingsId[foreign()],
        user: staff[site],
        overrideAccess: false,
      }),
    ).rejects.toThrow();
  });

  it("cannot create a page in the other site", async () => {
    await expect(
      payload.create({
        collection: "pages",
        data: { title: "Intrusion", slug: `intrusion-${site}`, tenant: tenantId[foreign()] },
        user: staff[site],
        overrideAccess: false,
      }),
    ).rejects.toThrow();
  });

  it("cannot update or delete the other site's page or settings", async () => {
    await expect(
      payload.update({
        collection: "pages",
        id: pageId[foreign()],
        data: { title: "Modifié par l'autre site" },
        user: staff[site],
        overrideAccess: false,
      }),
    ).rejects.toThrow();
    await expect(
      payload.update({
        collection: "site-settings",
        id: settingsId[foreign()],
        data: { siteName: "Modifié par l'autre site" },
        user: staff[site],
        overrideAccess: false,
      }),
    ).rejects.toThrow();
    await expect(
      payload.delete({
        collection: "pages",
        id: pageId[foreign()],
        user: staff[site],
        overrideAccess: false,
      }),
    ).rejects.toThrow();
    // A bulk update with no condition only reaches its own site.
    const bulk = await payload.update({
      collection: "pages",
      where: { slug: { equals: SEED_PAGE_SLUG } },
      data: {},
      user: staff[site],
      overrideAccess: false,
      depth: 0,
    });
    expect(bulk.docs.map((doc) => doc.tenant)).toEqual([tenantId[site]]);
  });

  it("cannot move its own page into the other site", async () => {
    await expect(
      payload.update({
        collection: "pages",
        id: pageId[site],
        data: { tenant: tenantId[foreign()] },
        user: staff[site],
        overrideAccess: false,
      }),
    ).rejects.toThrow();
  });

  it("can create, update and delete pages of its own site (control)", async () => {
    const page = await payload.create({
      collection: "pages",
      data: { title: "Brouillon", slug: `controle-${site}`, tenant: tenantId[site] },
      user: staff[site],
      overrideAccess: false,
      depth: 0,
    });
    expect(page.tenant).toBe(tenantId[site]);
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { title: "Brouillon modifié" },
      user: staff[site],
      overrideAccess: false,
    });
    await payload.delete({
      collection: "pages",
      id: page.id,
      user: staff[site],
      overrideAccess: false,
    });
  });

  // Afterwards, the other site's documents are exactly as seeded.
  it("leaves the other site's documents untouched", async () => {
    const page = await payload.findByID({
      collection: "pages",
      id: pageId[foreign()],
      overrideAccess: true,
    });
    expect(page.title).toBe(SEED_PAGES[foreign()].title);
  });
});

describe("visitor (no user)", () => {
  it("cannot create, update or delete pages or settings", async () => {
    await expect(
      payload.create({
        collection: "pages",
        data: { title: "Anonyme", slug: "anonyme", tenant: tenantId.upwilling },
        overrideAccess: false,
      }),
    ).rejects.toThrow();
    await expect(
      payload.update({
        collection: "site-settings",
        id: settingsId.careerboost,
        data: { siteName: "Anonyme" },
        overrideAccess: false,
      }),
    ).rejects.toThrow();
    await expect(
      payload.delete({ collection: "pages", id: pageId.upwilling, overrideAccess: false }),
    ).rejects.toThrow();
  });

  it("never sees drafts", async () => {
    await payload.create({
      collection: "pages",
      data: { title: "Brouillon caché", slug: "brouillon-cache", tenant: tenantId.upwilling },
      draft: true,
      overrideAccess: true, // test setup
    });
    const visible = await payload.find({
      collection: "pages",
      where: { slug: { equals: "brouillon-cache" } },
      overrideAccess: false,
    });
    expect(visible.totalDocs).toBe(0);
    expect(await findPublishedPage("upwilling", "brouillon-cache")).toBeNull();
  });
});

describe("pages served to a site (content findPublishedPage)", () => {
  it.each(SITES)("%s gets its own page for a slug both sites use", async (site) => {
    const page = await findPublishedPage(site, SEED_PAGE_SLUG);
    expect(page?.title).toBe(SEED_PAGES[site].title);
    expect(page?.tenant).toBe(tenantId[site]);
  });

  it("returns nothing for an unknown or malformed slug", async () => {
    expect(await findPublishedPage("careerboost", "page-inexistante")).toBeNull();
    expect(await findPublishedPage("careerboost", "../a-propos")).toBeNull();
  });
});

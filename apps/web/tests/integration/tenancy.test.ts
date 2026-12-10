import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  SEED_ADMIN,
  SEED_PAGE_SLUG,
  SEED_PAGES,
  SEED_PUBLIC,
  SEED_STAFF,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import { findPublishedPage } from "../../src/modules/content/server";
import { DUPLICATE_SETTINGS_MESSAGE } from "../../src/modules/core/collections/site-settings";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";

// Tenant isolation and roles (01_ARCHITECTURE.md §6 and §8, Tasks 3.2 and 3.3): for every tenant-scoped
// collection, reading, creating, updating and deleting across tenants must fail, as staff of the other site and as
// a visitor; and each role gets exactly its rights (super admin, UpWilling manager, Career Boost volunteer editor,
// trainer, public account, visitor). Every call acts for a request: overrideAccess false and the acting user, as
// the app does.
type Site = "upwilling" | "careerboost";
const SITES: readonly Site[] = ["upwilling", "careerboost"];
const other = (site: Site): Site => (site === "upwilling" ? "careerboost" : "upwilling");

let payload: Payload;
const tenantId = {} as Record<Site, number>;
type ActingUser = User & { collection: "users" };
const staff = {} as Record<Site, ActingUser>;
let superAdmin: ActingUser;
let trainer: ActingUser;
let publicAccount: ActingUser;

/** A seed account in the shape Payload gives req.user: the document plus its collection. */
async function actingUser(email: string): Promise<ActingUser> {
  const result = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  const found = result.docs[0];
  if (found === undefined) {
    throw new Error(`seed user ${email} is missing`);
  }
  return { ...found, collection: "users" };
}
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
  superAdmin = await actingUser(SEED_ADMIN.email);
  trainer = await actingUser(SEED_TRAINER.email);
  publicAccount = await actingUser(SEED_PUBLIC.email);
  for (const site of SITES) {
    staff[site] = await actingUser(SEED_STAFF[site].email);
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

  it("can create and update pages of its own site (control)", async () => {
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
      data: { title: "Brouillon modifié", _status: "published" },
      user: staff[site],
      overrideAccess: false,
    });
    await payload.delete({ collection: "pages", id: page.id, overrideAccess: true }); // cleanup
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

// ---- Roles (Task 3.3) -------------------------------------------------------------------------------------

const asUser = (user: ActingUser | undefined) =>
  user === undefined ? { overrideAccess: false } : { user, overrideAccess: false };

async function canOpenAdmin(user: ActingUser | null): Promise<boolean> {
  const admin = payload.collections.users.config.access.admin;
  if (admin === undefined) {
    throw new Error("users must define admin access");
  }
  return Boolean(await admin({ req: { user, payload } } as never));
}

describe("admin panel access", () => {
  it("is open to the super admin, staff and trainers, closed to public accounts and visitors", async () => {
    expect(await canOpenAdmin(superAdmin)).toBe(true);
    expect(await canOpenAdmin(staff.upwilling)).toBe(true);
    expect(await canOpenAdmin(staff.careerboost)).toBe(true);
    expect(await canOpenAdmin(trainer)).toBe(true);
    expect(await canOpenAdmin(publicAccount)).toBe(false);
    expect(await canOpenAdmin(null)).toBe(false);
  });

  it("shows content collections to content staff only (a trainer sees their own account only)", () => {
    for (const slug of ["pages", "site-settings", "media", "tenants"] as const) {
      const hidden = payload.collections[slug].config.admin.hidden;
      if (typeof hidden !== "function") {
        throw new Error(`${slug} must hide itself from non-staff`);
      }
      const isHidden = (user: ActingUser) => hidden({ user } as never);
      expect([superAdmin, staff.upwilling, staff.careerboost].map(isHidden)).toEqual([
        false,
        false,
        false,
      ]);
      expect(isHidden(trainer)).toBe(true);
    }
    expect(payload.collections.users.config.admin.hidden ?? false).toBe(false);
  });
});

describe("super admin", () => {
  it("reads and edits both sites' pages and settings", async () => {
    for (const collection of ["pages", "site-settings"] as const) {
      const result = await payload.find({ collection, depth: 0, ...asUser(superAdmin) });
      expect(new Set(result.docs.map((doc) => doc.tenant))).toEqual(
        new Set([tenantId.upwilling, tenantId.careerboost]),
      );
    }
    for (const site of SITES) {
      await payload.update({
        collection: "site-settings",
        id: settingsId[site],
        data: { contactEmail: `superadmin.${site}@example.test` },
        ...asUser(superAdmin),
      });
    }
  });

  it("creates accounts and grants roles and sites", async () => {
    const created = await payload.create({
      collection: "users",
      data: {
        email: "nouveau.benevole@example.test",
        password: "synthetic-password-1",
        roles: ["staff"],
        tenants: [{ tenant: tenantId.careerboost, role: "editor" }],
      },
      depth: 0,
      ...asUser(superAdmin),
    });
    expect(created.roles).toEqual(["staff"]);
    expect(created.tenants?.map((row) => [row.tenant, row.role])).toEqual([
      [tenantId.careerboost, "editor"],
    ]);
    await payload.delete({ collection: "users", id: created.id, ...asUser(superAdmin) });
  });

  it("cannot give a site a second settings document, and is told so in French", async () => {
    const before = await payload.findByID({
      collection: "site-settings",
      id: settingsId.careerboost,
      depth: 0,
      overrideAccess: true,
    });
    await expect(
      payload.create({
        collection: "site-settings",
        data: { tenant: tenantId.careerboost, siteName: "Doublon" },
        ...asUser(superAdmin),
      }),
    ).rejects.toThrow(DUPLICATE_SETTINGS_MESSAGE);
    const after = await payload.find({
      collection: "site-settings",
      where: { tenant: { equals: tenantId.careerboost } },
      depth: 0,
      overrideAccess: true,
    });
    expect(after.docs).toEqual([before]);
  });
});

describe("Career Boost volunteer (editor)", () => {
  it("edits Career Boost pages but cannot delete them or change the site settings", async () => {
    await payload.update({
      collection: "pages",
      id: pageId.careerboost,
      data: { title: SEED_PAGES.careerboost.title },
      ...asUser(staff.careerboost),
    });
    await expect(
      payload.delete({ collection: "pages", id: pageId.careerboost, ...asUser(staff.careerboost) }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      payload.update({
        collection: "site-settings",
        id: settingsId.careerboost,
        data: { siteName: "Modifié par un rédacteur" },
        ...asUser(staff.careerboost),
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("sees only the Career Boost site and nothing of the academy", async () => {
    const tenants = await payload.find({
      collection: "tenants",
      depth: 0,
      ...asUser(staff.careerboost),
    });
    expect(tenants.docs.map((tenant) => tenant.slug)).toEqual(["careerboost"]);
    const versions = await payload.findVersions({
      collection: "pages",
      depth: 0,
      ...asUser(staff.careerboost),
    });
    expect(versions.docs.every((doc) => doc.version.tenant === tenantId.careerboost)).toBe(true);
  });
});

describe("UpWilling manager", () => {
  it("edits the UpWilling settings and deletes UpWilling pages", async () => {
    await payload.update({
      collection: "site-settings",
      id: settingsId.upwilling,
      data: { contactEmail: "equipe.upwilling.contact@example.test" },
      ...asUser(staff.upwilling),
    });
    const page = await payload.create({
      collection: "pages",
      data: { title: "À supprimer", slug: "a-supprimer", tenant: tenantId.upwilling },
      depth: 0,
      ...asUser(staff.upwilling),
    });
    await payload.delete({ collection: "pages", id: page.id, ...asUser(staff.upwilling) });
  });
});

describe.each([
  ["staff of upwilling", () => staff.upwilling],
  ["staff of careerboost", () => staff.careerboost],
  ["trainer", () => trainer],
  ["public account", () => publicAccount],
])("accounts and roles, as %s", (_label, who) => {
  it("reads and edits its own account only", async () => {
    const user = who();
    const visible = await payload.find({ collection: "users", depth: 0, ...asUser(user) });
    expect(visible.docs.map((doc) => doc.id)).toEqual([user.id]);
    await expect(
      payload.findByID({ collection: "users", id: superAdmin.id, ...asUser(user) }),
    ).rejects.toThrow();
    await expect(
      payload.update({
        collection: "users",
        id: superAdmin.id,
        data: { name: "Piraté" },
        ...asUser(user),
      }),
    ).rejects.toThrow();
    await payload.update({
      collection: "users",
      id: user.id,
      data: { name: user.name ?? "Compte (test)" },
      ...asUser(user),
    });
  });

  it("cannot grant itself a role or a site", async () => {
    const user = who();
    const before = { roles: user.roles ?? [], tenants: user.tenants ?? [] };
    // Field-level access: Payload drops the protected fields from the write instead of failing it.
    const after = await payload.update({
      collection: "users",
      id: user.id,
      data: {
        roles: ["superAdmin", "staff"],
        tenants: [
          { tenant: tenantId.upwilling, role: "manager" },
          { tenant: tenantId.careerboost, role: "manager" },
        ],
      },
      depth: 0,
      ...asUser(user),
    });
    expect(after.roles ?? []).toEqual(before.roles);
    expect((after.tenants ?? []).map((row) => [row.tenant, row.role])).toEqual(
      before.tenants.map((row) => [row.tenant, row.role]),
    );
  });

  it("cannot create or delete accounts", async () => {
    await expect(
      payload.create({
        collection: "users",
        data: { email: "intrus@example.test", password: "synthetic-password-1" },
        ...asUser(who()),
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      payload.delete({ collection: "users", id: publicAccount.id, ...asUser(who()) }),
    ).rejects.toThrow();
  });
});

describe.each([
  ["trainer", () => trainer],
  ["public account", () => publicAccount],
])("content, as %s", (_label, who) => {
  it("reads published pages and settings like a visitor, never drafts", async () => {
    const pages = await payload.find({ collection: "pages", depth: 0, ...asUser(who()) });
    expect(pages.docs.length).toBeGreaterThan(0);
    expect(pages.docs.every((doc) => doc._status === "published")).toBe(true);
    const settings = await payload.find({
      collection: "site-settings",
      depth: 0,
      ...asUser(who()),
    });
    expect(settings.totalDocs).toBe(2);
    await expect(
      payload.findVersions({ collection: "pages", depth: 0, ...asUser(who()) }),
    ).rejects.toThrow();
  });

  it("cannot create, edit or delete any content, site or file", async () => {
    const user = who();
    await expect(
      payload.create({
        collection: "pages",
        data: { title: "Intrusion", slug: "intrusion-compte", tenant: tenantId.careerboost },
        ...asUser(user),
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      payload.update({
        collection: "pages",
        id: pageId.careerboost,
        data: { title: "Modifié" },
        ...asUser(user),
      }),
    ).rejects.toThrow();
    await expect(
      payload.update({
        collection: "site-settings",
        id: settingsId.upwilling,
        data: { siteName: "Modifié" },
        ...asUser(user),
      }),
    ).rejects.toThrow();
    await expect(
      payload.delete({ collection: "pages", id: pageId.upwilling, ...asUser(user) }),
    ).rejects.toThrow();
    await expect(payload.find({ collection: "tenants", ...asUser(user) })).rejects.toThrow();
    await expect(
      payload.update({
        collection: "media",
        where: {},
        data: { alt: "Modifié" },
        ...asUser(user),
      }),
    ).rejects.toThrow();
  });
});

describe("tenants and shared media", () => {
  it("only the super admin renames a site", async () => {
    await expect(
      payload.update({
        collection: "tenants",
        id: tenantId.upwilling,
        data: { name: "Renommé" },
        ...asUser(staff.upwilling),
      }),
    ).rejects.toThrow();
    const tenant = await payload.findByID({
      collection: "tenants",
      id: tenantId.upwilling,
      depth: 0,
      overrideAccess: true,
    });
    await payload.update({
      collection: "tenants",
      id: tenantId.upwilling,
      data: { name: tenant.name },
      ...asUser(superAdmin),
    });
  });

  it("staff may edit media; only the super admin deletes them", async () => {
    const media = await payload.find({
      collection: "media",
      depth: 0,
      limit: 1,
      overrideAccess: true,
    });
    const file = media.docs[0];
    expect(file).toBeDefined();
    const id = file?.id ?? Number.NaN;
    await payload.update({
      collection: "media",
      id,
      data: { alt: file?.alt ?? "" },
      ...asUser(staff.careerboost),
    });
    await expect(
      payload.delete({ collection: "media", id, ...asUser(staff.careerboost) }),
    ).rejects.toThrow();
    await expect(
      payload.delete({ collection: "media", id, ...asUser(staff.upwilling) }),
    ).rejects.toThrow();
  });
});

import { getPayload, type Payload, type TypedUser } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  SEED_PAGE_SLUG,
  SEED_REDIRECT,
  SEED_STAFF,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import { findPublishedPage, findRedirects, findSiteFrame } from "../../src/modules/content/server";
import { listPublishedPages } from "../../src/modules/content/services/pages";
import config from "../../src/payload.config";

// Navigation, footer, legal details and redirects against the real database (Task 5.2). Every write acts for a
// request (overrideAccess false and the acting user), as the admin does.
type Site = "upwilling" | "careerboost";
const SITES: readonly Site[] = ["upwilling", "careerboost"];

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const staff = {} as Record<Site, TypedUser>;
const pageId = {} as Record<Site, number>;
let trainer: TypedUser;

const as = (user: TypedUser) => ({ user, overrideAccess: false }) as const;

async function actingUser(email: string): Promise<TypedUser> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  if (docs[0] === undefined) {
    throw new Error(`seed user ${email} is missing`);
  }
  return { ...docs[0], collection: "users" };
}

/** Tags of the revalidation jobs queued by `change`. */
async function tagsQueuedBy(change: () => Promise<unknown>): Promise<string[]> {
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  await change();
  const { docs } = await payload.find({
    collection: "payload-jobs",
    where: { taskSlug: { equals: "revalidate" } },
    overrideAccess: true,
  });
  return docs.flatMap((job) => (job.input as { tags: string[] }).tags).sort();
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const tenant of tenants.docs) {
    tenantId[tenant.slug] = tenant.id;
  }
  trainer = await actingUser(SEED_TRAINER.email);
  for (const site of SITES) {
    staff[site] = await actingUser(SEED_STAFF[site].email);
    const pages = await payload.find({
      collection: "pages",
      where: {
        and: [{ tenant: { equals: tenantId[site] } }, { slug: { equals: SEED_PAGE_SLUG } }],
      },
      depth: 0,
      overrideAccess: true,
    });
    pageId[site] = pages.docs[0]?.id ?? Number.NaN;
  }
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe("navigation", () => {
  let navigationId: number;

  it("shows the default links until the site has its own", async () => {
    const { chrome } = await findSiteFrame("careerboost");
    expect(chrome.items.map(({ href }) => href)).toEqual([
      "/",
      "/actualites",
      "/documents",
      "/benevolat",
    ]);
  });

  it("is written by an editor of the site, for that site only, and refreshes it", async () => {
    const tags = await tagsQueuedBy(async () => {
      const created = await payload.create({
        collection: "navigation",
        data: {
          tenant: tenantId.careerboost,
          items: [
            { label: "Qui sommes-nous", page: pageId.careerboost },
            { label: "Contact", href: "/contact" },
          ],
          button: { label: "Devenir bénévole", href: "/benevolat" },
        },
        ...as(staff.careerboost),
      });
      navigationId = created.id;
    });
    expect(tags).toEqual(["careerboost:navigation:*"]);
    const { chrome } = await findSiteFrame("careerboost");
    expect(chrome.items).toEqual([
      { label: "Qui sommes-nous", href: `/${SEED_PAGE_SLUG}` },
      { label: "Contact", href: "/contact" },
    ]);
    expect(chrome.cta).toEqual({ label: "Devenir bénévole", href: "/benevolat" });
    expect((await findSiteFrame("upwilling")).chrome.items[0]?.label).toBe("Accueil");
  });

  it("refuses a second document for the site, in French", async () => {
    await expect(
      payload.create({
        collection: "navigation",
        data: { tenant: tenantId.careerboost },
        ...as(staff.careerboost),
      }),
    ).rejects.toThrow("Ce site a déjà sa navigation");
  });

  it("is closed to the other site's staff and to trainers", async () => {
    for (const user of [staff.upwilling, trainer]) {
      await expect(
        payload.update({
          collection: "navigation",
          id: navigationId,
          data: { items: [] },
          ...as(user),
        }),
      ).rejects.toThrow();
    }
    await expect(
      payload.create({
        collection: "navigation",
        data: { tenant: tenantId.careerboost },
        ...as(staff.upwilling),
      }),
    ).rejects.toThrow();
  });

  it("refuses a page of the other site and an unsafe or incomplete link", async () => {
    for (const link of [
      { label: "Autre site", page: pageId.upwilling },
      { label: "Piège", href: "javascript:alert(1)" },
      { label: "Sans adresse" },
      { label: "Les deux", page: pageId.careerboost, href: "/contact" },
    ]) {
      await expect(
        payload.update({
          collection: "navigation",
          id: navigationId,
          data: { items: [link] },
          ...as(staff.careerboost),
        }),
        link.label,
      ).rejects.toThrow();
    }
  });

  it("follows a renamed page and drops the link while the page is unpublished", async () => {
    const update = (data: { slug?: string; _status: "draft" | "published" }) =>
      payload.update({
        collection: "pages",
        id: pageId.careerboost,
        data,
        ...as(staff.careerboost),
      });
    await update({ slug: "qui-sommes-nous", _status: "published" });
    expect((await findSiteFrame("careerboost")).chrome.items[0]?.href).toBe("/qui-sommes-nous");
    await update({ _status: "draft" });
    expect((await findSiteFrame("careerboost")).chrome.items.map(({ label }) => label)).toEqual([
      "Contact",
    ]);
    await update({ slug: SEED_PAGE_SLUG, _status: "published" });
  });
});

it("shows the legal details of the site's own settings in its footer", async () => {
  const settings = await payload.find({
    collection: "site-settings",
    where: { tenant: { equals: tenantId.upwilling } },
    overrideAccess: true,
  });
  const id = settings.docs[0]?.id ?? Number.NaN;
  await payload.update({
    collection: "site-settings",
    id,
    data: { legal: { entityName: "Société Exemple (test)" } },
    ...as(staff.upwilling),
  });
  const { chrome } = await findSiteFrame("upwilling");
  expect(chrome.footer.legalEntity).toContain("Société Exemple (test) · [À compléter");
  expect((await findSiteFrame("careerboost")).chrome.footer.legalEntity).not.toContain("Exemple");
});

it("lets the academy's editors replace a regulatory template, on their site only (AC-15)", async () => {
  const slug = "indicateurs-de-resultats";
  const addresses = async (site: Site) =>
    (await listPublishedPages(site)).map((published) => published.slug);
  // The sitemap is built from this list: a template nobody replaced is not in it.
  expect(await addresses("upwilling")).not.toContain(slug);

  const { id } = await payload.create({
    collection: "pages",
    data: { title: "Page synthétique", slug, tenant: tenantId.upwilling, _status: "draft" },
    draft: true,
    ...as(staff.upwilling),
  });
  expect(await findPublishedPage("upwilling", slug)).toBeNull();

  await payload.update({
    collection: "pages",
    id,
    data: { _status: "published" },
    ...as(staff.upwilling),
  });
  expect((await findPublishedPage("upwilling", slug))?.title).toBe("Page synthétique");
  expect(await addresses("upwilling")).toContain(slug);
  expect(await findPublishedPage("careerboost", slug)).toBeNull();
  expect(await addresses("careerboost")).not.toContain(slug);
});

describe("redirects", () => {
  const create = (site: Site, from: string, to: string, user = staff[site]) =>
    payload.create({
      collection: "redirects",
      data: { tenant: tenantId[site], from, to },
      ...as(user),
    });

  it("belongs to one site, is stored in one form and refreshes that site", async () => {
    const tags = await tagsQueuedBy(() => create("careerboost", " /Ancienne-Page/ ", "/a-propos"));
    expect(tags).toEqual(["careerboost:redirects:*"]);
    expect(await findRedirects("careerboost")).toEqual(
      expect.arrayContaining([
        { ...SEED_REDIRECT, permanent: true },
        { from: "/ancienne-page", to: "/a-propos", permanent: true },
      ]),
    );
    expect(await findRedirects("upwilling")).toEqual([]);
    // The other site may redirect the same address elsewhere.
    await create("upwilling", "/ancienne-page", "/formations");
  });

  it("refuses duplicates, loops and the application's own addresses", async () => {
    // The editor's own messages, not the database's.
    for (const [from, to, message] of [
      ["/ancienne-page", "/contact", "a déjà une redirection"],
      ["/a-propos", "/ancienne-page", "elle-même redirigée"],
      ["/meme", "/Meme#haut", "la même que l'ancienne"],
      ["/admin/x", "/a-propos", "utilisée par le site"],
      ["/autre", "javascript:alert(1)", "adresse « https"],
    ] as const) {
      await expect(create("careerboost", from, to), from).rejects.toMatchObject({
        data: { errors: [{ message: expect.stringContaining(message) as string }] },
      });
    }
  });

  it("is closed to the other site's staff and to trainers", async () => {
    for (const user of [staff.upwilling, trainer]) {
      await expect(create("careerboost", "/intrus", "/a-propos", user)).rejects.toThrow();
    }
  });

  it("lets an editor correct a redirect, and only a manager delete one", async () => {
    const { docs } = await payload.find({
      collection: "redirects",
      overrideAccess: true,
      depth: 0,
    });
    const of = (site: Site) => docs.find((doc) => doc.tenant === tenantId[site])?.id ?? Number.NaN;
    await payload.update({
      collection: "redirects",
      id: of("careerboost"),
      data: { to: "/contact" },
      ...as(staff.careerboost),
    });
    await expect(
      payload.delete({
        collection: "redirects",
        id: of("careerboost"),
        ...as(staff.careerboost),
      }),
    ).rejects.toThrow();
    const tags = await tagsQueuedBy(() =>
      payload.delete({ collection: "redirects", id: of("upwilling"), ...as(staff.upwilling) }),
    );
    expect(tags).toEqual(["upwilling:redirects:*"]);
  });
});

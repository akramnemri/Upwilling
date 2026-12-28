import { getPayload, type Payload, type PayloadRequest, type TypedUser } from "payload";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SEED_BLOCKS_PAGE_SLUG, SEED_BLOCKS_PAGES } from "../../scripts/seed-blocks-page";
import {
  SEED_ADMIN,
  SEED_IMAGE_ALT,
  SEED_PUBLIC,
  SEED_STAFF,
  SEED_TRAINER,
  seed,
} from "../../scripts/seed-data";
import { findPagePreview, findPublishedPage } from "../../src/modules/content/server";
import config from "../../src/payload.config";
import type { Page } from "../../src/payload-types";
import { richTextWithLink, SAFE_LINKS, UNSAFE_LINKS } from "../factories/rich-text";

// The page builder against the real database (Task 5.1): what a publication refuses, who sees a draft, and which
// site a file belongs to. Every call acts for a request (overrideAccess false and the acting user), as the app does.
type Site = "upwilling" | "careerboost";
const SITES: readonly Site[] = ["upwilling", "careerboost"];

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const staff = {} as Record<Site, TypedUser>;
const imageId = {} as Record<Site, number>;
let superAdmin: TypedUser;
let trainer: TypedUser;
let publicAccount: TypedUser;

const as = (user: TypedUser) => ({ user, overrideAccess: false }) as const;

async function actingUser(email: string): Promise<TypedUser> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  const found = docs[0];
  if (found === undefined) {
    throw new Error(`seed user ${email} is missing`);
  }
  return { ...found, collection: "users" };
}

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
    const images = await payload.find({
      collection: "media",
      where: { tenant: { equals: tenantId[site] } },
      depth: 0,
      overrideAccess: true,
    });
    imageId[site] = images.docs[0]?.id ?? Number.NaN;
  }
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

/** Publishes a new page of `site` as its own staff. */
const publish = (site: Site, data: Partial<Page> & { slug: string }) =>
  payload.create({
    collection: "pages",
    data: { title: "Page de test", tenant: tenantId[site], ...data, _status: "published" },
    ...as(staff[site]),
  });

/** The French messages of the refusal, by field. */
async function refusal(attempt: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await attempt;
  } catch (error) {
    const { errors } =
      (error as { data?: { errors?: { path: string; message: string }[] } }).data ?? {};
    if (errors !== undefined) {
      return Object.fromEntries(errors.map(({ path, message }) => [path, message]));
    }
    throw error;
  }
  throw new Error("the page was published");
}

const hero = (data: object = {}) => ({
  blockType: "hero" as const,
  title: "Titre",
  lead: "Texte",
  ...data,
});

describe("the published page", () => {
  it.each(SITES)("%s: comes with its blocks and its own site's image", async (site) => {
    const page = await findPublishedPage(site, SEED_BLOCKS_PAGE_SLUG);
    expect(page?.layout).toHaveLength(11);
    const [first] = page?.layout ?? [];
    expect(first).toMatchObject({
      blockType: "hero",
      title: SEED_BLOCKS_PAGES[site].heroTitle,
      image: { id: imageId[site], alt: SEED_IMAGE_ALT },
    });
    expect(page?.seo).toMatchObject({
      title: SEED_BLOCKS_PAGES[site].seoTitle,
      image: { sizes: { share: { width: 1200, height: 630 }, large: { width: 1280 } } },
    });
  });
});

describe("page addresses", () => {
  it.each(["compte", "admin", "api", "dev", "formations"])(
    "refuses the reserved address %s",
    async (slug) => {
      expect((await refusal(publish("upwilling", { slug })))["slug"]).toContain("réservée");
    },
  );

  it("says in French that an address is taken on the site; the other site may use it", async () => {
    await publish("upwilling", { slug: "adresse-prise" });
    expect((await refusal(publish("upwilling", { slug: "adresse-prise" })))["slug"]).toContain(
      "déjà prise",
    );
    await expect(publish("careerboost", { slug: "adresse-prise" })).resolves.toBeDefined();
  });

  it("gives a duplicated page an address of its own, unpublished", async () => {
    const page = await publish("upwilling", { slug: "modele" });
    const copy = await payload.duplicate({
      collection: "pages",
      id: page.id,
      // As the admin's « Dupliquer » button sends it.
      data: { _status: "draft" },
      ...as(staff.upwilling),
    });
    expect(copy).toMatchObject({ slug: "modele-copie", _status: "draft" });
  });

  it("checks an existing page when its new address is published", async () => {
    const page = await publish("upwilling", { slug: "avant" });
    const change = payload.update({
      collection: "pages",
      id: page.id,
      data: { slug: "adresse-prise", _status: "published" },
      ...as(staff.upwilling),
    });
    expect((await refusal(change))["slug"]).toContain("déjà prise");
  });
});

describe("what a publication refuses in the blocks", () => {
  it("an incomplete block, which a draft accepts", async () => {
    const layout = [{ blockType: "hero", title: "Titre seul" }] as unknown as NonNullable<
      Page["layout"]
    >;
    const page = await payload.create({
      collection: "pages",
      data: { title: "Brouillon", slug: "incomplet", tenant: tenantId.upwilling, layout },
      draft: true,
      ...as(staff.upwilling),
    });
    const attempt = payload.update({
      collection: "pages",
      id: page.id,
      data: { _status: "published" },
      ...as(staff.upwilling),
    });
    expect(Object.keys(await refusal(attempt))).toEqual(["layout.0.lead"]);
  });

  it("an unsafe link, and a hero that does not open the page", async () => {
    const unsafe = hero({ actions: [{ label: "Lien", href: "javascript:alert(1)" }] });
    expect(
      Object.keys(await refusal(publish("upwilling", { slug: "lien", layout: [unsafe] }))),
    ).toEqual(["layout.0.actions.0.href"]);
    expect(
      (await refusal(publish("upwilling", { slug: "deux-heros", layout: [hero(), hero()] })))[
        "layout"
      ],
    ).toContain("premier bloc");
  });

  it("an unsafe link in the introduction text, but not an ordinary one", async () => {
    for (const url of UNSAFE_LINKS) {
      const attempt = publish("upwilling", { slug: "lien-texte", content: richTextWithLink(url) });
      expect(Object.keys(await refusal(attempt)), url).toContain("content");
    }
    for (const [index, url] of SAFE_LINKS.entries()) {
      const slug = `lien-texte-${index}`;
      await expect(
        publish("upwilling", { slug, content: richTextWithLink(url) }),
        url,
      ).resolves.toBeDefined();
    }
  });

  it.each(SITES)("%s: an image of the other site, in a block or as sharing image", async (site) => {
    const foreign = imageId[site === "upwilling" ? "careerboost" : "upwilling"];
    expect(
      Object.keys(
        await refusal(
          publish(site, {
            slug: "image-etrangere",
            layout: [hero({ image: foreign })],
            seo: { image: foreign },
          }),
        ),
      ).sort(),
    ).toEqual(["layout.0.image", "seo.image"]);
    await expect(
      publish(site, { slug: "image-du-site", layout: [hero({ image: imageId[site] })] }),
    ).resolves.toBeDefined();
  });
});

describe("drafts and previews", () => {
  let draftId: number;

  beforeAll(async () => {
    // Published once, then changed as a draft: the state an autosave leaves behind.
    const page = await publish("careerboost", { slug: "page-suivie", title: "Version publiée" });
    draftId = page.id;
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { title: "Version en préparation", layout: [hero({ title: "Bloc en préparation" })] },
      draft: true,
      autosave: true,
      ...as(staff.careerboost),
    });
  });

  it("the public keeps the published version while a draft is prepared", async () => {
    const page = await findPublishedPage("careerboost", "page-suivie");
    expect(page?.title).toBe("Version publiée");
    expect(JSON.stringify(page)).not.toContain("en préparation");
  });

  it("a visitor cannot ask Payload for the draft either", async () => {
    const page = await payload.findByID({
      collection: "pages",
      id: draftId,
      draft: true,
      overrideAccess: false,
      disableErrors: true,
    });
    expect(JSON.stringify(page)).not.toContain("en préparation");
  });

  it("a page never published stays unknown to the public", async () => {
    await payload.create({
      collection: "pages",
      data: { title: "Secret", slug: "jamais-publiee", tenant: tenantId.careerboost },
      draft: true,
      ...as(staff.careerboost),
    });
    expect(await findPublishedPage("careerboost", "jamais-publiee")).toBeNull();
  });

  it("previews the draft for the site's staff and a super admin", async () => {
    for (const user of [staff.careerboost, superAdmin]) {
      const preview = await findPagePreview(user, String(draftId));
      expect(preview?.site).toBe("careerboost");
      expect(preview?.page.title).toBe("Version en préparation");
      expect(preview?.page.layout?.[0]).toMatchObject({ title: "Bloc en préparation" });
    }
  });

  it("refuses the preview to everyone else, the other site's staff included", async () => {
    for (const user of [null, publicAccount, trainer, staff.upwilling]) {
      expect(await findPagePreview(user, String(draftId))).toBeNull();
    }
  });

  it("answers null for an address that is not a page id", async () => {
    for (const id of ["0", "-1", "1e3", "abc", "99999999", "99999999999999999999", "1 OR 1=1"]) {
      expect(await findPagePreview(superAdmin, id)).toBeNull();
    }
  });
});

describe("files belong to one site", () => {
  it("staff see and change their own site's files only", async () => {
    const seen = await payload.find({ collection: "media", depth: 0, ...as(staff.upwilling) });
    expect(seen.docs.map((doc) => doc.tenant)).toEqual(seen.docs.map(() => tenantId.upwilling));
    expect(seen.totalDocs).toBeGreaterThan(0);
    const rename = (id: number) =>
      payload.update({
        collection: "media",
        id,
        data: { alt: SEED_IMAGE_ALT },
        ...as(staff.upwilling),
      });
    await expect(rename(imageId.upwilling)).resolves.toBeDefined();
    await expect(rename(imageId.careerboost)).rejects.toThrow();
  });

  it("a manager deletes files of their site, an editor none, nobody the other site's", async () => {
    const copy = await payload.create({
      collection: "media",
      data: { alt: "À supprimer", tenant: tenantId.careerboost },
      file: { data: TINY_PNG, mimetype: "image/png", name: "tiny.png", size: TINY_PNG.length },
      ...as(staff.careerboost),
    });
    // Seed roles: editor at Career Boost, manager at UpWilling.
    for (const user of [staff.careerboost, staff.upwilling]) {
      await expect(
        payload.delete({ collection: "media", id: copy.id, ...as(user) }),
      ).rejects.toThrow();
    }
    const own = await payload.create({
      collection: "media",
      data: { alt: "À supprimer", tenant: tenantId.upwilling },
      file: { data: TINY_PNG, mimetype: "image/png", name: "tiny.png", size: TINY_PNG.length },
      ...as(staff.upwilling),
    });
    await expect(
      payload.delete({ collection: "media", id: own.id, ...as(staff.upwilling) }),
    ).resolves.toBeDefined();
  });

  it("anyone downloads the file itself, the other site's staff included", async () => {
    const read = payload.collections.media.config.access.read;
    for (const user of [null, publicAccount, staff.upwilling, staff.careerboost]) {
      const req = { user, payload } as unknown as PayloadRequest;
      expect(await read({ req, isReadingStaticFile: true })).toBe(true);
    }
  });
});

// Smallest valid PNG (1×1 transparent pixel): no binary fixture file in the repository.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

import { createLocalReq, getAccessResults, getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { SEED_FEATURED_NEWS, SEED_HIGHLIGHTED_NEWS, SEED_NEWS } from "../../scripts/seed-news";
import {
  findNewsHighlightedBy,
  findPublishedNews,
  findPublishedNewsArticle,
  findPublishedNewsSlugs,
  MAX_HIGHLIGHTS,
  NEWS_PER_PAGE,
} from "../../src/modules/content/services/news";
import config from "../../src/payload.config";
import type { News, User } from "../../src/payload-types";

// News (Task 5.3, CB-05) against a real database: who may read and write them, what the pages list, and which caches
// a change refreshes. The pages themselves are covered by tests/e2e/news.spec.ts.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };

let payload: Payload;
const tenantId = {} as Record<Site, number>;
/** The seed's staff: a manager on the academy, an editor on the association. */
const staff = {} as Record<Site, ActingUser>;
let trainer: ActingUser;
let publicAccount: ActingUser;
let content: News["content"];

const asUser = (user: ActingUser) => ({ user, overrideAccess: false as const });

async function actingUser(email: string): Promise<ActingUser> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  const user = docs[0];
  if (user === undefined) {
    throw new Error(`seed user ${email} is missing`);
  }
  return { ...user, collection: "users" };
}

async function seeded(site: Site, slug: string): Promise<News> {
  const { docs } = await payload.find({
    collection: "news",
    where: { and: [{ tenant: { equals: tenantId[site] } }, { slug: { equals: slug } }] },
    depth: 0,
    overrideAccess: true,
  });
  const article = docs[0];
  if (article === undefined) {
    throw new Error(`seed article ${slug} is missing`);
  }
  return article;
}

let count = 0;
/** A synthetic article, published by default. Each one has its own address. */
function article(site: Site, overrides: Partial<News> = {}) {
  count += 1;
  return {
    title: `Actualité synthétique ${count}`,
    slug: `synthetique-${count}`,
    summary: "Résumé synthétique.",
    publishedOn: "2025-01-10T12:00:00.000Z",
    content,
    tenant: tenantId[site],
    _status: "published" as const,
    ...overrides,
  };
}

async function queuedTags(): Promise<string[]> {
  const { docs } = await payload.find({
    collection: "payload-jobs",
    where: { taskSlug: { equals: "revalidate" } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs.flatMap((job) => (job.input as { tags: string[] }).tags).sort();
}

const clearQueue = () =>
  payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const tenant of tenants.docs) {
    tenantId[tenant.slug] = tenant.id;
  }
  for (const site of ["upwilling", "careerboost"] as const) {
    staff[site] = await actingUser(SEED_STAFF[site].email);
  }
  trainer = await actingUser(SEED_TRAINER.email);
  publicAccount = await actingUser(SEED_PUBLIC.email);
  content = (await seeded("careerboost", SEED_FEATURED_NEWS.slug)).content;
}, 120_000);

beforeEach(async () => {
  await clearQueue();
});

afterAll(async () => {
  await payload.destroy();
});

describe("what the pages list", () => {
  it("puts featured articles first, then the newest, without repeating any across pages", async () => {
    const first = await findPublishedNews("careerboost", 1);
    const second = await findPublishedNews("careerboost", 2);
    expect(first).toHaveLength(NEWS_PER_PAGE);
    expect(first[0]).toMatchObject({ slug: SEED_FEATURED_NEWS.slug, featured: true });
    const rest = [...first.slice(1), ...second].map(({ publishedOn }) => publishedOn);
    expect(rest).toEqual([...rest].sort().reverse());
    const slugs = [...first, ...second].map(({ slug }) => slug);
    expect(slugs.sort()).toEqual(SEED_NEWS.careerboost.map(({ slug }) => slug).sort());
  });

  it("shows neither a draft nor the pending change of a published article", async () => {
    const draft = await payload.create({
      collection: "news",
      data: article("careerboost", { _status: "draft", highlightOnOtherSite: true }),
      draft: true,
      overrideAccess: true,
    });
    const published = await payload.create({
      collection: "news",
      data: article("careerboost"),
      overrideAccess: true,
    });
    await payload.update({
      collection: "news",
      id: published.id,
      data: { title: "Titre pas encore publié", _status: "draft" },
      draft: true,
      ...asUser(staff.careerboost),
    });

    expect(await findPublishedNewsSlugs("careerboost")).not.toContain(draft.slug);
    expect(await findPublishedNewsArticle("careerboost", draft.slug)).toBeNull();
    expect((await findNewsHighlightedBy("careerboost")).map(({ slug }) => slug)).not.toContain(
      draft.slug,
    );
    expect((await findPublishedNewsArticle("careerboost", published.slug))?.title).toBe(
      published.title,
    );
    for (const { id } of [draft, published]) {
      await payload.delete({ collection: "news", id, overrideAccess: true });
    }
  });

  it("keeps each article on its own site, even with the same address on both", async () => {
    const slug = SEED_HIGHLIGHTED_NEWS.careerboost.slug;
    expect(await findPublishedNewsArticle("upwilling", slug)).toBeNull();
    const own = await payload.create({
      collection: "news",
      data: article("upwilling", { slug, title: "Le même nom, sur l’académie" }),
      overrideAccess: true,
    });
    expect((await findPublishedNewsArticle("upwilling", slug))?.title).toBe(own.title);
    expect((await findPublishedNewsArticle("careerboost", slug))?.title).toBe(
      SEED_HIGHLIGHTED_NEWS.careerboost.title,
    );
    await expect(
      payload.create({
        collection: "news",
        data: article("upwilling", { slug }),
        overrideAccess: true,
      }),
    ).rejects.toThrow();
    await payload.delete({ collection: "news", id: own.id, overrideAccess: true });
  });
});

describe("showing an article on the other site", () => {
  it("lists only the articles chosen for it, newest first, a few at most", async () => {
    expect((await findNewsHighlightedBy("careerboost")).map(({ slug }) => slug)).toEqual([
      SEED_HIGHLIGHTED_NEWS.careerboost.slug,
    ]);
    const added = [];
    for (let day = 1; day <= MAX_HIGHLIGHTS; day += 1) {
      added.push(
        await payload.create({
          collection: "news",
          data: article("careerboost", {
            highlightOnOtherSite: true,
            publishedOn: `2027-01-0${day}T12:00:00.000Z`,
          }),
          overrideAccess: true,
        }),
      );
    }
    expect((await findNewsHighlightedBy("careerboost")).map(({ slug }) => slug)).toEqual(
      added.map(({ slug }) => slug).reverse(),
    );
    for (const { id } of added) {
      await payload.delete({ collection: "news", id, overrideAccess: true });
    }
  });

  it("comes with its image, whose record the other site's staff cannot read", async () => {
    const { slug } = SEED_HIGHLIGHTED_NEWS.upwilling;
    const shown = (await findNewsHighlightedBy("upwilling")).find((card) => card.slug === slug);
    // Cropped for cards, whole on the article.
    expect(shown?.image).toMatchObject({ width: 1200, height: 630 });
    expect(shown?.image?.url).toMatch(/\/api\/media\/file\//);
    const own = await findPublishedNewsArticle("upwilling", slug);
    expect(own?.fullImage).toMatchObject({ width: 1280, height: 720 });

    const image = (await seeded("upwilling", slug)).image;
    const visible = await payload.count({
      collection: "media",
      where: { id: { equals: typeof image === "object" ? image?.id : image } },
      ...asUser(staff.careerboost),
    });
    expect(visible.totalDocs).toBe(0);
  });

  it("refuses an image of the other site", async () => {
    const { image } = await seeded("upwilling", SEED_HIGHLIGHTED_NEWS.upwilling.slug);
    await expect(
      payload.create({
        collection: "news",
        data: article("careerboost", { image: image ?? null }),
        ...asUser(staff.careerboost),
      }),
    ).rejects.toMatchObject({ data: { errors: [{ path: "image" }] } });
  });

  it("gives the other site's staff no access to it: no read in the admin, no draft, no change", async () => {
    const shown = await seeded("careerboost", SEED_HIGHLIGHTED_NEWS.careerboost.slug);
    await payload.update({
      collection: "news",
      id: shown.id,
      data: { title: "Brouillon confidentiel", _status: "draft" },
      draft: true,
      overrideAccess: true,
    });
    const academyManager = asUser(staff.upwilling);
    for (const draft of [false, true]) {
      const { docs } = await payload.find({
        collection: "news",
        draft,
        depth: 0,
        pagination: false,
        ...academyManager,
      });
      expect(docs.length).toBeGreaterThan(0);
      expect(docs.every(({ tenant }) => tenant === tenantId.upwilling)).toBe(true);
    }
    const versions = await payload.findVersions({
      collection: "news",
      where: { parent: { equals: shown.id } },
      ...academyManager,
    });
    expect(versions.docs).toEqual([]);
    await expect(
      payload.findByID({ collection: "news", id: shown.id, draft: true, ...academyManager }),
    ).rejects.toThrow();
    await expect(
      payload.update({
        collection: "news",
        id: shown.id,
        data: { highlightOnOtherSite: false },
        ...academyManager,
      }),
    ).rejects.toThrow();
    await expect(
      payload.delete({ collection: "news", id: shown.id, ...academyManager }),
    ).rejects.toThrow();
  });

  it("is decided by a manager of the article's site; an editor's choice is ignored", async () => {
    const byEditor = await payload.create({
      collection: "news",
      data: article("careerboost", { highlightOnOtherSite: true }),
      ...asUser(staff.careerboost),
    });
    expect(byEditor.highlightOnOtherSite).toBe(false);
    const stillOff = await payload.update({
      collection: "news",
      id: byEditor.id,
      data: { highlightOnOtherSite: true, _status: "published" },
      ...asUser(staff.careerboost),
    });
    expect(stillOff.highlightOnOtherSite).toBe(false);

    const byManager = await payload.create({
      collection: "news",
      data: article("upwilling", { highlightOnOtherSite: true }),
      ...asUser(staff.upwilling),
    });
    expect(byManager.highlightOnOtherSite).toBe(true);
    const copy = await payload.duplicate({
      collection: "news",
      id: byManager.id,
      data: { slug: "copie-synthetique" },
      ...asUser(staff.upwilling),
    });
    expect(copy.highlightOnOtherSite).toBe(false);
    for (const { id } of [byEditor, byManager, copy]) {
      await payload.delete({ collection: "news", id, overrideAccess: true });
    }
  });

  it("is offered to managers on the creation screen, before the article has a site", async () => {
    const mayTick = async (user: ActingUser) => {
      const req = await createLocalReq({ user }, payload);
      const { collections } = await getAccessResults({ req });
      // `true` stands for every right on every field.
      const fields = collections?.news?.fields;
      const box = typeof fields === "object" ? fields.highlightOnOtherSite : fields;
      return typeof box === "object" ? box.create === true : box === true;
    };
    expect(await mayTick(staff.upwilling)).toBe(true);
    expect(await mayTick(staff.careerboost)).toBe(false);
  });

  it("does not come back when an editor restores a version from before it was withdrawn", async () => {
    const shown = await payload.create({
      collection: "news",
      data: article("careerboost", { highlightOnOtherSite: true }),
      overrideAccess: true,
    });
    await payload.update({
      collection: "news",
      id: shown.id,
      data: { highlightOnOtherSite: false, _status: "published" },
      overrideAccess: true,
    });
    const { docs } = await payload.findVersions({
      collection: "news",
      where: { parent: { equals: shown.id } },
      sort: "createdAt",
      ...asUser(staff.careerboost),
    });
    expect(docs[0]?.version.highlightOnOtherSite).toBe(true);
    await payload.restoreVersion({
      collection: "news",
      id: docs[0]?.id ?? "",
      ...asUser(staff.careerboost),
    });
    expect((await findNewsHighlightedBy("careerboost")).map(({ slug }) => slug)).not.toContain(
      shown.slug,
    );
    await payload.delete({ collection: "news", id: shown.id, overrideAccess: true });
  });
});

describe("who may read and write news", () => {
  it("an editor writes on their site only and does not delete; a manager deletes", async () => {
    await expect(
      payload.create({
        collection: "news",
        data: article("upwilling"),
        ...asUser(staff.careerboost),
      }),
    ).rejects.toThrow();
    const own = await payload.create({
      collection: "news",
      data: article("careerboost"),
      ...asUser(staff.careerboost),
    });
    await expect(
      payload.delete({ collection: "news", id: own.id, ...asUser(staff.careerboost) }),
    ).rejects.toThrow();
    await payload.delete({ collection: "news", id: own.id, overrideAccess: true });

    const academy = await payload.create({
      collection: "news",
      data: article("upwilling"),
      ...asUser(staff.upwilling),
    });
    await payload.delete({ collection: "news", id: academy.id, ...asUser(staff.upwilling) });
    expect(await findPublishedNewsSlugs("upwilling")).not.toContain(academy.slug);
  });

  it("a visitor, a trainer and a public account read published articles and write nothing", async () => {
    const draft = await payload.create({
      collection: "news",
      data: article("careerboost", { _status: "draft" }),
      draft: true,
      overrideAccess: true,
    });
    for (const access of [
      { overrideAccess: false as const },
      asUser(trainer),
      asUser(publicAccount),
    ]) {
      const { docs } = await payload.find({
        collection: "news",
        draft: true,
        depth: 0,
        pagination: false,
        ...access,
      });
      expect(docs.length).toBeGreaterThan(0);
      expect(docs.map(({ id }) => id)).not.toContain(draft.id);
      await expect(
        payload.create({ collection: "news", data: article("careerboost"), ...access }),
      ).rejects.toThrow();
    }
    await payload.delete({ collection: "news", id: draft.id, overrideAccess: true });
  });

  it("says in French, on the address field, that the site already uses an address", async () => {
    await expect(
      payload.create({
        collection: "news",
        data: article("careerboost", { slug: SEED_FEATURED_NEWS.slug }),
        ...asUser(staff.careerboost),
      }),
    ).rejects.toMatchObject({
      data: { errors: [{ path: "slug", message: "Adresse déjà prise par une autre actualité." }] },
    });
  });

  it("refuses an unsafe link in the text, and accepts an ordinary one", async () => {
    const withLink = (type: "link" | "autolink", url: string) => {
      const block = { format: "" as const, indent: 0, version: 1, direction: "ltr" as const };
      const text = { type: "text", text: "Lien", format: 0, mode: "normal", style: "", detail: 0 };
      const link = {
        ...block,
        type,
        id: "lien",
        fields: { linkType: "custom", newTab: false, url },
        children: [{ ...text, version: 1 }],
      };
      const paragraph = { ...block, type: "paragraph", children: [link] };
      return payload.create({
        collection: "news",
        data: article("careerboost", {
          content: { root: { ...block, type: "root", children: [paragraph] } },
        }),
        ...asUser(staff.careerboost),
      });
    };
    for (const type of ["link", "autolink"] as const) {
      for (const url of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,x"]) {
        await expect(withLink(type, url), `${type} ${url}`).rejects.toMatchObject({
          data: {
            errors: expect.arrayContaining([
              expect.objectContaining({ path: "content" }),
            ]) as unknown,
          },
        });
      }
    }
    await expect(withLink("link", "https://example.test/page")).resolves.toBeDefined();
  });

  it("refuses an address the site cannot serve or refresh", async () => {
    for (const slug of ["Majuscules", "avec espace", "a".repeat(101)]) {
      await expect(
        payload.create({
          collection: "news",
          data: article("careerboost", { slug }),
          ...asUser(staff.careerboost),
        }),
      ).rejects.toThrow();
    }
  });
});

describe("cache refresh", () => {
  it("an ordinary article refreshes its own site only", async () => {
    const created = await payload.create({
      collection: "news",
      data: article("careerboost"),
      ...asUser(staff.careerboost),
    });
    expect(await queuedTags()).toEqual(["careerboost:news:*", `careerboost:news:${created.slug}`]);
    await payload.delete({ collection: "news", id: created.id, overrideAccess: true });
  });

  it("a highlighted article refreshes both sites when shown, withdrawn and deleted", async () => {
    const bothSites = (slug: string) => [
      "careerboost:news:*",
      "upwilling:news:*",
      `upwilling:news:${slug}`,
    ];
    const created = await payload.create({
      collection: "news",
      data: article("upwilling", { highlightOnOtherSite: true }),
      ...asUser(staff.upwilling),
    });
    expect(await queuedTags()).toEqual(bothSites(created.slug));

    await clearQueue();
    await payload.update({
      collection: "news",
      id: created.id,
      data: { highlightOnOtherSite: false, _status: "published" },
      ...asUser(staff.upwilling),
    });
    expect(await queuedTags()).toEqual(bothSites(created.slug));

    // Shown again, then unpublished while a draft is pending: the other site must drop it too.
    await payload.update({
      collection: "news",
      id: created.id,
      data: { highlightOnOtherSite: true, _status: "published" },
      ...asUser(staff.upwilling),
    });
    await payload.update({
      collection: "news",
      id: created.id,
      data: { highlightOnOtherSite: false, _status: "draft" },
      draft: true,
      ...asUser(staff.upwilling),
    });
    await clearQueue();
    await payload.update({
      collection: "news",
      id: created.id,
      data: { _status: "draft" },
      ...asUser(staff.upwilling),
    });
    expect(await queuedTags()).toEqual(bothSites(created.slug));
    expect(await findNewsHighlightedBy("upwilling")).toHaveLength(1);
    await payload.delete({ collection: "news", id: created.id, overrideAccess: true });
  });

  it("a draft never published refreshes nothing", async () => {
    const draft = await payload.create({
      collection: "news",
      data: article("careerboost", { _status: "draft" }),
      draft: true,
      ...asUser(staff.careerboost),
    });
    expect(await queuedTags()).toEqual([]);
    await payload.delete({ collection: "news", id: draft.id, overrideAccess: true });
  });
});

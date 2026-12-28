import { getPayload, type Payload } from "payload";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SEED_PAGE_SLUG, SEED_STAFF, seed } from "../../scripts/seed-data";
import { revalidationSecret } from "../../src/modules/core/revalidation/secret";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";

// The worker's HTTP call is replaced by a spy: these tests cover what the cms container queues after an edit and
// what the worker's pass sends, not the web container (its endpoint has unit tests; the whole chain is checked by
// hand on the dev server, see the task report).
const send = vi.hoisted(() => vi.fn<(args: Record<string, unknown>) => Promise<void>>());
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: send }));

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const staff = {} as Record<Site, ActingUser>;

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

async function seedPageId(site: Site): Promise<number> {
  const page = (
    await payload.find({
      collection: "pages",
      where: {
        and: [{ tenant: { equals: tenantId[site] } }, { slug: { equals: SEED_PAGE_SLUG } }],
      },
      depth: 0,
      overrideAccess: true,
    })
  ).docs[0];
  if (page === undefined) {
    throw new Error(`seed page of ${site} is missing`);
  }
  return page.id;
}

/** What is waiting in the queue: one entry per revalidation job, as the worker would receive it. */
async function queuedRevalidations(): Promise<{ site: string; tags: string[] }[]> {
  const jobs = await payload.find({
    collection: "payload-jobs",
    where: { taskSlug: { equals: "revalidate" } },
    depth: 0,
    overrideAccess: true,
    sort: "createdAt",
  });
  return jobs.docs.map((job) => {
    const input = job.input as { site: string; tags: string[] };
    return { site: input.site, tags: [...input.tags].sort() };
  });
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
  await clearQueue();
}, 120_000);

afterEach(async () => {
  send.mockReset();
  await clearQueue();
});

afterAll(async () => {
  await payload.destroy();
});

describe("editorial changes queue revalidations (cms container)", () => {
  it("a published edit queues the page and its site's page list, for that site only", async () => {
    await payload.update({
      collection: "pages",
      id: await seedPageId("careerboost"),
      data: { title: "À propos (modifié)", _status: "published" },
      overrideAccess: false,
      user: staff.careerboost,
    });
    expect(await queuedRevalidations()).toEqual([
      { site: "careerboost", tags: ["careerboost:pages:*", "careerboost:pages:a-propos"] },
    ]);
  });

  it("a draft of a page never published queues nothing; publishing it does", async () => {
    const page = await payload.create({
      collection: "pages",
      data: { title: "Brouillon", slug: "brouillon", tenant: tenantId.upwilling, _status: "draft" },
      draft: true,
      overrideAccess: false,
      user: staff.upwilling,
    });
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { title: "Brouillon (suite)" },
      draft: true,
      overrideAccess: false,
      user: staff.upwilling,
    });
    expect(await queuedRevalidations()).toEqual([]);

    await payload.update({
      collection: "pages",
      id: page.id,
      data: { _status: "published" },
      overrideAccess: false,
      user: staff.upwilling,
    });
    expect(await queuedRevalidations()).toEqual([
      { site: "upwilling", tags: ["upwilling:pages:*", "upwilling:pages:brouillon"] },
    ]);
  });

  it("a renamed page refreshes its old and its new address", async () => {
    const page = await payload.create({
      collection: "pages",
      data: {
        title: "Ancien nom",
        slug: "ancien-nom",
        tenant: tenantId.upwilling,
        _status: "published",
      },
      overrideAccess: false,
      user: staff.upwilling,
    });
    await clearQueue();
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { slug: "nouveau-nom", _status: "published" },
      overrideAccess: false,
      user: staff.upwilling,
    });
    expect(await queuedRevalidations()).toEqual([
      {
        site: "upwilling",
        tags: ["upwilling:pages:*", "upwilling:pages:ancien-nom", "upwilling:pages:nouveau-nom"],
      },
    ]);
  });

  it("unpublishing and deleting a page refresh it, so it leaves the site", async () => {
    const page = await payload.create({
      collection: "pages",
      data: {
        title: "Éphémère",
        slug: "ephemere",
        tenant: tenantId.upwilling,
        _status: "published",
      },
      overrideAccess: false,
      user: staff.upwilling,
    });
    await clearQueue();
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { _status: "draft" },
      overrideAccess: false,
      user: staff.upwilling,
    });
    expect(await queuedRevalidations()).toEqual([
      { site: "upwilling", tags: ["upwilling:pages:*", "upwilling:pages:ephemere"] },
    ]);

    // Published again, then deleted by the site's manager.
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { _status: "published" },
      overrideAccess: false,
      user: staff.upwilling,
    });
    await clearQueue();
    await payload.delete({
      collection: "pages",
      id: page.id,
      overrideAccess: false,
      user: staff.upwilling,
    });
    expect(await queuedRevalidations()).toEqual([
      { site: "upwilling", tags: ["upwilling:pages:*", "upwilling:pages:ephemere"] },
    ]);
  });

  it("an edited image refreshes its site, and the news the other site shows", async () => {
    const image = (
      await payload.find({
        collection: "media",
        where: { tenant: { equals: tenantId.careerboost } },
        depth: 0,
        overrideAccess: true,
      })
    ).docs[0];
    await payload.update({
      collection: "media",
      id: image?.id ?? Number.NaN,
      data: { alt: "Nouveau texte alternatif" },
      overrideAccess: false,
      user: staff.careerboost,
    });
    expect(await queuedRevalidations()).toEqual([
      { site: "careerboost", tags: ["careerboost:media:*"] },
      { site: "upwilling", tags: ["upwilling:news:*"] },
    ]);
  });

  it("autosaving a draft of a published page queues nothing", async () => {
    await payload.update({
      collection: "pages",
      id: await seedPageId("upwilling"),
      data: { title: "En préparation" },
      draft: true,
      autosave: true,
      overrideAccess: false,
      user: staff.upwilling,
    });
    expect(await queuedRevalidations()).toEqual([]);
  });

  it("unpublishing a page whose next version is being prepared still refreshes it", async () => {
    const page = await payload.create({
      collection: "pages",
      data: {
        title: "En ligne",
        slug: "en-ligne",
        tenant: tenantId.upwilling,
        _status: "published",
      },
      overrideAccess: false,
      user: staff.upwilling,
    });
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { title: "Suite", slug: "adresse-en-preparation" },
      draft: true,
      autosave: true,
      overrideAccess: false,
      user: staff.upwilling,
    });
    await clearQueue();
    await payload.update({
      collection: "pages",
      id: page.id,
      data: { _status: "draft" },
      overrideAccess: false,
      user: staff.upwilling,
    });
    // The address visitors know, not the one of the draft.
    expect(await queuedRevalidations()).toEqual([
      { site: "upwilling", tags: ["upwilling:pages:*", "upwilling:pages:en-ligne"] },
    ]);
  });

  // Payload hands the hook the pending draft as "previous": the page visitors see must be refreshed all the same.
  it("a published page with a pending draft is refreshed when unpublished, renamed or deleted", async () => {
    const asStaff = { overrideAccess: false, user: staff.upwilling } as const;
    const publishedWithDraft = async (slug: string, draft: { title: string; slug?: string }) => {
      const { id } = await payload.create({
        collection: "pages",
        data: { title: slug, slug, tenant: tenantId.upwilling, _status: "published" },
        ...asStaff,
      });
      await payload.update({ collection: "pages", id, data: draft, draft: true, ...asStaff });
      await clearQueue();
      return id;
    };
    const refreshed = (...slugs: string[]) => [
      { site: "upwilling", tags: ["*", ...slugs].map((slug) => `upwilling:pages:${slug}`) },
    ];

    const id = await publishedWithDraft("retiree", { title: "Suite" });
    await payload.update({ collection: "pages", id, data: { _status: "draft" }, ...asStaff });
    expect(await queuedRevalidations()).toEqual(refreshed("retiree"));
    await clearQueue();
    // Off the site now: what follows concerns no visitor.
    await payload.update({
      collection: "pages",
      id,
      data: { title: "Encore" },
      draft: true,
      ...asStaff,
    });
    expect(await queuedRevalidations()).toEqual([]);

    const renamed = await publishedWithDraft("adresse-a", { title: "B", slug: "adresse-b" });
    await payload.update({
      collection: "pages",
      id: renamed,
      data: { _status: "published" },
      ...asStaff,
    });
    expect(await queuedRevalidations()).toEqual(refreshed("adresse-a", "adresse-b"));

    const deleted = await publishedWithDraft("supprimee", { title: "Suite" });
    await payload.delete({ collection: "pages", id: deleted, ...asStaff });
    expect(await queuedRevalidations()).toEqual(refreshed("supprimee"));
  });

  it("trainings follow the same rule: a draft queues nothing, unpublishing does", async () => {
    const asStaff = { overrideAccess: false, user: staff.upwilling } as const;
    const training = (
      await payload.find({
        collection: "trainings",
        where: { _status: { equals: "published" } },
        depth: 0,
        limit: 1,
        overrideAccess: true,
      })
    ).docs[0];
    const id = training?.id ?? Number.NaN;
    await payload.update({
      collection: "trainings",
      id,
      data: { title: "En préparation" },
      draft: true,
      ...asStaff,
    });
    expect(await queuedRevalidations()).toEqual([]);
    const unpublished = [
      {
        site: "upwilling",
        tags: ["upwilling:trainings:*", `upwilling:trainings:${training?.slug}`],
      },
    ];
    await payload.update({ collection: "trainings", id, data: { _status: "draft" }, ...asStaff });
    expect(await queuedRevalidations()).toEqual(unpublished);
  });

  it("a change to a site's settings queues that site's settings tag", async () => {
    const settings = await payload.find({
      collection: "site-settings",
      where: { tenant: { equals: tenantId.upwilling } },
      depth: 0,
      overrideAccess: true,
    });
    await payload.update({
      collection: "site-settings",
      id: settings.docs[0]?.id ?? Number.NaN,
      data: { contactEmail: "contact@example.test" },
      overrideAccess: false,
      user: staff.upwilling,
    });
    expect(await queuedRevalidations()).toEqual([
      { site: "upwilling", tags: ["upwilling:site-settings:settings"] },
    ]);
  });

  it("a refused change queues nothing (the job is in the same transaction)", async () => {
    await expect(
      payload.update({
        collection: "pages",
        id: await seedPageId("upwilling"),
        data: { title: "Intrusion", _status: "published" },
        overrideAccess: false,
        user: staff.careerboost,
      }),
    ).rejects.toThrow();
    expect(await queuedRevalidations()).toEqual([]);
  });
});

describe("the worker's pass", () => {
  it("sends the tags to the site's web container with the derived secret", async () => {
    send.mockResolvedValue(undefined);
    await payload.update({
      collection: "pages",
      id: await seedPageId("upwilling"),
      data: { title: "À propos (bis)", _status: "published" },
      overrideAccess: true,
    });

    await payload.jobs.run({ limit: 5 });
    expect(send).toHaveBeenCalledTimes(1);
    const [args] = send.mock.calls[0] ?? [];
    expect(args).toMatchObject({
      // Locally the dev server serves both sites; in a stack it is `http://web-<site>:3000`.
      baseUrl: "http://localhost:3000",
      site: "upwilling",
      // Derived from PAYLOAD_SECRET (vitest.config.ts sets the integration value).
      secret: revalidationSecret(process.env.PAYLOAD_SECRET ?? ""),
    });
    expect([...((args?.tags as string[] | undefined) ?? [])].sort()).toEqual([
      "upwilling:pages:*",
      "upwilling:pages:a-propos",
    ]);
    expect(await queuedRevalidations()).toEqual([]);
  });

  it("keeps a failed revalidation in the queue, to be retried with a delay", async () => {
    send.mockRejectedValue(new Error("revalidation refused by web-upwilling: HTTP 503"));
    await payload.update({
      collection: "pages",
      id: await seedPageId("upwilling"),
      data: { title: "À propos (ter)", _status: "published" },
      overrideAccess: true,
    });

    await payload.jobs.run({ limit: 5 });
    const job = (
      await payload.find({
        collection: "payload-jobs",
        where: { taskSlug: { equals: "revalidate" } },
        depth: 0,
        overrideAccess: true,
      })
    ).docs[0];
    expect(job?.totalTried).toBe(1);
    expect(job?.hasError).toBeFalsy();
    expect(new Date(job?.waitUntil ?? 0).getTime()).toBeGreaterThan(Date.now());
  });
});

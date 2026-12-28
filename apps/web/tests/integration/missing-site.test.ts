import {
  createLocalReq,
  getPayload,
  type Payload,
  type RequiredDataFromCollectionSlug,
} from "payload";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_STAFF, SEED_STAFF_PASSWORD, seed } from "../../scripts/seed-data";
import { pdfFile } from "../../scripts/seed-documents";
import { MISSING_SITE_MESSAGE } from "../../src/modules/core/tenancy/missing-site";
import config from "../../src/payload.config";
import { type ActingUser, findActingUser, loadSiteIds, type Site } from "./support";

// What happens when the admin sends no site, or an empty one, as its first page does without the plugin's cookie
// (src/modules/core/tenancy/missing-site.ts), against a real database.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const MANAGER = { email: "responsable.careerboost@example.test", name: "Responsable (test)" };
const BOTH_SITES = { email: "deux.sites@example.test", name: "Deux sites (test)" };
const REFUSED = { status: 400, message: MISSING_SITE_MESSAGE };

let payload: Payload;
const tenantId = {} as Record<Site, number>;
/** Works on the association only. */
let editor: ActingUser;
let manager: ActingUser;
let bothSites: ActingUser;
let admin: ActingUser;

/** The admin sends `null`; a direct API call may send nothing at all. */
const NOT_SENT = [{ tenant: null }, {}];

const asUser = (user: ActingUser) => ({ user, overrideAccess: false as const });

let count = 0;
function createDraft(user: ActingUser, site: { tenant?: number | null }) {
  count += 1;
  return payload.create({
    collection: "news",
    data: { title: `Brouillon synthétique ${count}`, slug: `brouillon-${count}`, ...site },
    draft: true,
    depth: 0,
    ...asUser(user),
  });
}

function createDocument(user: ActingUser, site: { tenant?: number | null }) {
  count += 1;
  const data: RequiredDataFromCollectionSlug<"documents"> = {
    title: `Document synthétique ${count}`,
    category: "other",
    documentDate: "2025-03-01T12:00:00.000Z",
    isPublic: false,
    ...site,
  };
  return payload.create({
    collection: "documents",
    data,
    file: pdfFile(`sans-site-${count}.pdf`),
    depth: 0,
    ...asUser(user),
  });
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, {} as Record<Site, number>);
  const row = (site: Site) => ({ tenant: tenantId[site], role: "manager" as const });
  for (const [account, tenants] of [
    [MANAGER, [row("careerboost")]],
    [BOTH_SITES, [row("upwilling"), row("careerboost")]],
  ] as const) {
    await payload.create({
      collection: "users",
      data: {
        ...account,
        password: SEED_STAFF_PASSWORD,
        roles: ["staff"],
        tenants: [...tenants],
        _verified: true,
      },
      overrideAccess: true,
    });
  }
  editor = await findActingUser(payload, SEED_STAFF.careerboost.email);
  manager = await findActingUser(payload, MANAGER.email);
  bothSites = await findActingUser(payload, BOTH_SITES.email);
  admin = await findActingUser(payload, SEED_ADMIN.email);
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

describe("someone who works on one site", () => {
  it.each(NOT_SENT)("saves a news draft on that site, and finds it again (%o)", async (site) => {
    const draft = await createDraft(editor, site);
    expect(draft.tenant).toBe(tenantId.careerboost);
    const found = await payload.findByID({
      collection: "news",
      id: draft.id,
      draft: true,
      ...asUser(editor),
    });
    expect(found.title).toBe(draft.title);
  });

  it.each(NOT_SENT)("saves a document on that site (%o)", async (site) => {
    expect((await createDocument(manager, site)).tenant).toBe(tenantId.careerboost);
  });

  it("gets that site whatever the admin's cookie says", async () => {
    const req = await createLocalReq({ user: editor }, payload);
    req.headers = new Headers({ cookie: `payload-tenant=${tenantId.upwilling}` });
    const draft = await payload.create({
      collection: "news",
      data: { title: "Autre cookie", slug: "autre-cookie" },
      draft: true,
      depth: 0,
      req,
      ...asUser(editor),
    });
    expect(draft.tenant).toBe(tenantId.careerboost);
  });

  it("is still refused on the other site: a site that was sent is never replaced", async () => {
    await expect(createDraft(editor, { tenant: tenantId.upwilling })).rejects.toThrow();
    await expect(createDocument(manager, { tenant: tenantId.upwilling })).rejects.toThrow();
  });
});

describe("someone who works on several sites, or on all of them", () => {
  it.each(NOT_SENT)("is asked to choose one, for drafts too (%o)", async (site) => {
    for (const user of [bothSites, admin]) {
      await expect(createDraft(user, site)).rejects.toMatchObject(REFUSED);
      await expect(createDocument(user, site)).rejects.toMatchObject(REFUSED);
      // Autosaved: the plugin alone would silently take the first site of the account.
      await expect(
        payload.create({
          collection: "pages",
          data: { title: "Page sans site", ...site },
          draft: true,
          ...asUser(user),
        }),
      ).rejects.toMatchObject(REFUSED);
    }
  });

  it("writes on the site they sent", async () => {
    for (const user of [bothSites, admin]) {
      const site = { tenant: tenantId.careerboost };
      expect((await createDraft(user, site)).tenant).toBe(site.tenant);
      expect((await createDocument(user, site)).tenant).toBe(site.tenant);
    }
  });

  it("uses the site chosen in the admin's menu when the screen sends none", async () => {
    const req = await createLocalReq({ user: bothSites }, payload);
    req.headers = new Headers({ cookie: `payload-tenant=${tenantId.careerboost}` });
    const page = await payload.create({
      collection: "pages",
      data: {},
      draft: true,
      depth: 0,
      req,
      ...asUser(bothSites),
    });
    expect(page.tenant).toBe(tenantId.careerboost);
  });

  it("cannot take a document's site away, and changes the rest without sending it", async () => {
    const draft = await createDraft(admin, { tenant: tenantId.careerboost });
    const change = (data: { title?: string; tenant?: null }) =>
      payload.update({
        collection: "news",
        id: draft.id,
        data,
        draft: true,
        depth: 0,
        ...asUser(admin),
      });
    await expect(change({ tenant: null })).rejects.toMatchObject(REFUSED);
    expect(await change({ title: "Titre changé" })).toMatchObject({
      title: "Titre changé",
      tenant: tenantId.careerboost,
    });
  });
});

describe("writes without a staff user", () => {
  it("are left as they were", async () => {
    // The system may still store a draft without a site; a super admin can then edit it and give it one.
    const draft = await payload.create({
      collection: "news",
      data: { title: "Écriture système", slug: "ecriture-systeme" },
      draft: true,
      depth: 0,
      overrideAccess: true,
    });
    expect(draft.tenant ?? null).toBeNull();
    const update = (data: { title?: string; tenant?: number }) =>
      payload.update({
        collection: "news",
        id: draft.id,
        data,
        draft: true,
        depth: 0,
        ...asUser(admin),
      });
    expect((await update({ title: "Toujours sans site" })).tenant ?? null).toBeNull();
    expect((await update({ tenant: tenantId.careerboost })).tenant).toBe(tenantId.careerboost);
  });
});

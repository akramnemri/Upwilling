/**
 * Seed data (Tasks 3.1, 3.2), synthetic only. Safe to apply again: existing records are left untouched.
 * Run by `pnpm seed` (scripts/seed.ts) and by the integration tests. The two tenants themselves come from
 * a migration, never from here.
 */
import type { Payload } from "payload";
import sharp from "sharp";

import type { Page } from "../src/payload-types";

// Synthetic, local-only logins for http://admin.localhost:3000/admin (CLAUDE.md: no real data).
// All three share one password; the seed refuses any DEPLOY_ENV other than local (scripts/seed.ts).
const LOCAL_PASSWORD = "local-admin-only-1";

export const SEED_ADMIN = {
  email: "admin@example.test",
  password: LOCAL_PASSWORD,
  name: "Administrateur local",
} as const;

/** One editor per site, for the isolation checks (Task 3.2). Roles come with Task 3.3. */
export const SEED_STAFF = {
  upwilling: { email: "equipe.upwilling@example.test", name: "Équipe UpWilling (test)" },
  careerboost: { email: "benevole.careerboost@example.test", name: "Bénévole Career Boost (test)" },
} as const;

export const SEED_STAFF_PASSWORD = LOCAL_PASSWORD;

export const SEED_IMAGE_ALT = "Image de démonstration (dégradé bleu)";

/** The same slug on both sites, with different text: the host decides which one a visitor sees. */
export const SEED_PAGE_SLUG = "a-propos";
export const SEED_PAGES = {
  upwilling: {
    title: "À propos de l'académie (démonstration)",
    text: "Page de démonstration du site de l'académie UpWilling.",
  },
  careerboost: {
    title: "À propos de l'association (démonstration)",
    text: "Page de démonstration du site de l'association Career Boost.",
  },
} as const;

const SITE_SETTINGS = {
  upwilling: { siteName: "UpWilling Académie", contactEmail: "contact.upwilling@example.test" },
  careerboost: { siteName: "Career Boost", contactEmail: "contact.careerboost@example.test" },
} as const;

type TenantSlug = keyof typeof SEED_PAGES;
const TENANTS: readonly TenantSlug[] = ["upwilling", "careerboost"];

export type SeedResult = { created: string[] };

// The seed acts as the system, not for a request: there is no user to check access against. Every call
// below passes overrideAccess: true and no user on purpose (the multi-tenant plugin then lets it write to
// any tenant).
export async function seed(payload: Payload): Promise<SeedResult> {
  const created: string[] = [];
  const tenantIds = await findTenantIds(payload);
  const allTenants = TENANTS.map((tenant) => ({ tenant: tenantIds[tenant] }));

  if (await ensureUser(payload, { ...SEED_ADMIN, tenants: allTenants })) {
    created.push("admin");
  }
  for (const tenant of TENANTS) {
    const staff = SEED_STAFF[tenant];
    const data = {
      ...staff,
      password: SEED_STAFF_PASSWORD,
      tenants: [{ tenant: tenantIds[tenant] }],
    };
    if (await ensureUser(payload, data)) {
      created.push(`staff:${tenant}`);
    }
  }

  for (const tenant of TENANTS) {
    const existingSettings = await payload.count({
      collection: "site-settings",
      where: { tenant: { equals: tenantIds[tenant] } },
      overrideAccess: true,
    });
    if (existingSettings.totalDocs === 0) {
      await payload.create({
        collection: "site-settings",
        data: { ...SITE_SETTINGS[tenant], tenant: tenantIds[tenant] },
        overrideAccess: true,
      });
      created.push(`settings:${tenant}`);
    }

    const existingPages = await payload.count({
      collection: "pages",
      where: {
        and: [{ tenant: { equals: tenantIds[tenant] } }, { slug: { equals: SEED_PAGE_SLUG } }],
      },
      overrideAccess: true,
    });
    if (existingPages.totalDocs === 0) {
      await payload.create({
        collection: "pages",
        data: {
          title: SEED_PAGES[tenant].title,
          slug: SEED_PAGE_SLUG,
          content: paragraph(SEED_PAGES[tenant].text),
          tenant: tenantIds[tenant],
          _status: "published",
        },
        overrideAccess: true,
      });
      created.push(`page:${tenant}`);
    }
  }

  const existingImages = await payload.count({
    collection: "media",
    where: { alt: { equals: SEED_IMAGE_ALT } },
    overrideAccess: true,
  });
  if (existingImages.totalDocs === 0) {
    await payload.create({
      collection: "media",
      data: { alt: SEED_IMAGE_ALT },
      file: await syntheticImage(),
      overrideAccess: true,
    });
    created.push("image");
  }

  return { created };
}

async function findTenantIds(payload: Payload): Promise<Record<TenantSlug, number>> {
  const result = await payload.find({
    collection: "tenants",
    depth: 0,
    limit: 10,
    overrideAccess: true,
  });
  const ids: Partial<Record<TenantSlug, number>> = {};
  for (const tenant of result.docs) {
    ids[tenant.slug] = tenant.id;
  }
  if (ids.upwilling === undefined || ids.careerboost === undefined) {
    throw new Error("The tenants are missing: run `pnpm migrate` before `pnpm seed`.");
  }
  return { upwilling: ids.upwilling, careerboost: ids.careerboost };
}

/** Creates the user unless one with this email exists; returns whether it was created. */
async function ensureUser(
  payload: Payload,
  data: { email: string; password: string; name: string; tenants: { tenant: number }[] },
): Promise<boolean> {
  const existing = await payload.count({
    collection: "users",
    where: { email: { equals: data.email } },
    overrideAccess: true,
  });
  if (existing.totalDocs > 0) {
    return false;
  }
  await payload.create({ collection: "users", data, overrideAccess: true });
  return true;
}

/** Lexical rich text with one paragraph, the shape Payload's editor stores. */
function paragraph(text: string): NonNullable<Page["content"]> {
  return {
    root: {
      type: "root",
      format: "",
      indent: 0,
      version: 1,
      direction: "ltr",
      children: [
        {
          type: "paragraph",
          format: "",
          indent: 0,
          version: 1,
          direction: "ltr",
          textFormat: 0,
          textStyle: "",
          children: [
            { type: "text", text, format: 0, style: "", mode: "normal", detail: 0, version: 1 },
          ],
        },
      ],
    },
  };
}

/** A generated 640×360 PNG: no photo or third-party file in the repository. */
async function syntheticImage(): Promise<{
  data: Buffer;
  mimetype: string;
  name: string;
  size: number;
}> {
  const data = await sharp({
    create: { width: 640, height: 360, channels: 3, background: { r: 30, g: 64, b: 175 } },
  })
    .png()
    .toBuffer();
  return { data, mimetype: "image/png", name: "seed-demo.png", size: data.length };
}

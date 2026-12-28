import { listCatalogPaths } from "../modules/catalog/server";
import { legalPageSlugs, NEWS_PATH } from "../modules/content";
import { listNewsPaths, listSitemapPages } from "../modules/content/server";
import type { TenantSlug } from "../modules/core";
import { getSiteFeatures } from "../modules/core/server";
import { DOCUMENTS_PATH, DOCUMENTS_SITE } from "../modules/documents";
import { FORM_PATHS, siteOffersForm, type FormKind } from "../modules/forms";
import { DONATE_PATH, JOIN_PATH, MEMBERSHIP_SITE } from "../modules/membership";

type Entry = { path: string; updatedAt?: string };

/** The addresses of a site worth finding from a search engine: every published page, none of the legal templates. */
export async function listSitemapEntries(tenant: TenantSlug): Promise<Entry[]> {
  const [pages, news, catalog] = await Promise.all([
    listSitemapPages(tenant),
    listNewsPaths(tenant),
    listCatalogPaths(tenant),
  ]);
  const forms = (Object.keys(FORM_PATHS) as FormKind[]).filter((kind) =>
    siteOffersForm(tenant, kind),
  );
  // Listed only while one can actually join or give (both off by default, Tasks 5.5, 5.6).
  const features = tenant === MEMBERSHIP_SITE ? await getSiteFeatures(tenant) : null;
  return [
    ...pages,
    ...[...news, ...catalog].map((path) => ({ path })),
    ...forms.map((kind) => ({ path: FORM_PATHS[kind] })),
    ...(features?.membership === true ? [{ path: JOIN_PATH }] : []),
    ...(features?.donations === true ? [{ path: DONATE_PATH }] : []),
    // The list only, never the files (ADR-029).
    ...(tenant === DOCUMENTS_SITE ? [{ path: DOCUMENTS_PATH }] : []),
  ];
}

/** Every address a visitor can open: the above, the legal templates, and the news list while it is still empty. */
export async function listVisitorPaths(tenant: TenantSlug): Promise<ReadonlySet<string>> {
  return new Set([
    ...(await listSitemapEntries(tenant)).map(({ path }) => path),
    ...legalPageSlugs(tenant).map((slug) => `/${slug}`),
    NEWS_PATH,
  ]);
}

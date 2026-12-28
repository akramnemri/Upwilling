import type { MetadataRoute } from "next";

import { listCatalogPaths } from "../modules/catalog/server";
import { listNewsPaths, listSitemapPages, requestedSite } from "../modules/content/server";
import { getSiteFeatures } from "../modules/core/server";
import { DOCUMENTS_PATH, DOCUMENTS_SITE } from "../modules/documents";
import { FORM_PATHS, siteOffersForm, type FormKind } from "../modules/forms";
import { JOIN_PATH, MEMBERSHIP_SITE } from "../modules/membership";

type Entry = { path: string; updatedAt?: string };

/**
 * sitemap.xml of the requested site (Task 5.2): the pages a visitor can open, and nothing else (no draft, no legal
 * template still to be written, no account page). Empty on the admin host.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = await requestedSite();
  if (site === null || site.origin === null) {
    return [];
  }
  const { origin } = site;
  const { tenant } = site.target;
  const [pages, news, catalog] = await Promise.all([
    listSitemapPages(tenant),
    listNewsPaths(tenant),
    listCatalogPaths(tenant),
  ]);
  const forms = (Object.keys(FORM_PATHS) as FormKind[]).filter((kind) =>
    siteOffersForm(tenant, kind),
  );
  // Listed only while one can actually join (off by default, Task 5.5).
  const joining = tenant === MEMBERSHIP_SITE && (await getSiteFeatures(tenant)).membership;
  const entries: Entry[] = [
    ...pages,
    ...[...news, ...catalog].map((path) => ({ path })),
    ...forms.map((kind) => ({ path: FORM_PATHS[kind] })),
    ...(joining ? [{ path: JOIN_PATH }] : []),
    // The list only, never the files (ADR-029).
    ...(tenant === DOCUMENTS_SITE ? [{ path: DOCUMENTS_PATH }] : []),
  ];
  return entries.map(({ path, updatedAt }) => ({
    url: `${origin}${path}`,
    ...(updatedAt === undefined ? {} : { lastModified: updatedAt }),
  }));
}

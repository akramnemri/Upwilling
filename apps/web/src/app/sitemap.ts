import type { MetadataRoute } from "next";

import { listSitemapPages, requestedSite } from "../modules/content/server";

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
  const entries: Entry[] = await listSitemapPages(site.target.tenant);
  return entries.map(({ path, updatedAt }) => ({
    url: `${origin}${path}`,
    ...(updatedAt === undefined ? {} : { lastModified: updatedAt }),
  }));
}

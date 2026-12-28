import type { MetadataRoute } from "next";

import { requestedSite } from "../modules/content/server";
import { listSitemapEntries } from "./public-paths";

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
  const entries = await listSitemapEntries(tenant);
  return entries.map(({ path, updatedAt }) => ({
    url: `${origin}${path}`,
    ...(updatedAt === undefined ? {} : { lastModified: updatedAt }),
  }));
}

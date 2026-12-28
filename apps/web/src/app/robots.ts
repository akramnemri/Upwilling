import type { MetadataRoute } from "next";

import { requestedSite } from "../modules/content/server";

/**
 * robots.txt of the requested host (Task 5.2). What keeps recette and the admin out of search engines is the
 * `noindex` on every response (proxy.ts), which a crawler only sees if it may open the page: so nothing is
 * disallowed there, on purpose. Only an indexable site announces its sitemap.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const site = await requestedSite();
  if (site === null || !site.indexable || site.origin === null) {
    return { rules: { userAgent: "*", allow: "/" } };
  }
  return {
    // The images and files of the pages are served under /api; nothing else there is for a search engine.
    rules: { userAgent: "*", allow: ["/", "/api/media/file/"], disallow: "/api/" },
    sitemap: `${site.origin}/sitemap.xml`,
  };
}

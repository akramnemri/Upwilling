import { unstable_cache } from "next/cache";

import type { Page } from "../../../payload-types";
import { cacheTag, WHOLE_COLLECTION, type TenantSlug } from "../../core";
import { PAGE_SLUG_PATTERN } from "../page-rules";
import { findPublishedPage, findPublishedPageSlugs } from "./pages";

/**
 * Safety net (plan D4): cached page data is read again from the database at most an hour later, even if a
 * revalidation from the worker never arrived.
 */
export const PUBLISHED_PAGE_TTL_SECONDS = 3600;

/**
 * Cached reads of published pages for the web containers (01_ARCHITECTURE.md §5.4, Task 3.5b). Next.js' data
 * cache (`unstable_cache`, the model without Cache Components: ADR-007 update) keeps each result in this
 * container, tagged `<site>:pages:<slug>` and `<site>:pages:*`; the worker's call to the internal endpoint marks
 * them stale after an edit. A stale result is still served while the fresh one is read (stale-while-revalidate),
 * so a database or revalidation failure leaves the last good version online.
 *
 * Only slugs of published pages reach the per-page cache: a slug nobody published is answered from the cached
 * list, so random addresses cannot fill the container's cache.
 */
export async function getPublishedPage(tenant: TenantSlug, slug: string): Promise<Page | null> {
  if (!PAGE_SLUG_PATTERN.test(slug)) {
    return null;
  }
  const slugs = await unstable_cache(
    () => findPublishedPageSlugs(tenant),
    ["content:published-page-slugs", tenant],
    {
      tags: [cacheTag(tenant, "pages", WHOLE_COLLECTION)],
      revalidate: PUBLISHED_PAGE_TTL_SECONDS,
    },
  )();
  if (!slugs.includes(slug)) {
    return null;
  }
  return unstable_cache(
    () => findPublishedPage(tenant, slug),
    ["content:published-page", tenant, slug],
    {
      // The page carries its images' addresses and alternative texts: an edited image refreshes it too.
      tags: [cacheTag(tenant, "pages", slug), cacheTag(tenant, "media", WHOLE_COLLECTION)],
      revalidate: PUBLISHED_PAGE_TTL_SECONDS,
    },
  )();
}

import { getPayloadClient } from "../../../lib/payload-client";
import type { Page } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import { PAGE_SLUG_PATTERN } from "../page-rules";

/**
 * The published page `slug` of one site, or null (Task 3.2). The tenant is the caller's: always the one resolved
 * from the request host (core `resolveHost`), never a value from the URL or the body.
 *
 * Read as a visitor (no user, access checked): drafts are never returned, and the tenant condition keeps the
 * other site's page with the same slug out.
 */
export async function findPublishedPage(tenant: TenantSlug, slug: string): Promise<Page | null> {
  if (!PAGE_SLUG_PATTERN.test(slug)) {
    return null;
  }
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "pages",
    where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: slug } }] },
    draft: false,
    // Images of the blocks and of the SEO tab, read with a visitor's rights like the page itself.
    depth: 1,
    limit: 1,
    overrideAccess: false,
  });
  return result.docs[0] ?? null;
}

/**
 * Every published page of one site, by address (Task 3.5b): lets the cached read refuse unknown slugs before caching
 * anything for them, and feeds the sitemap (Task 5.2). Read as a visitor, like `findPublishedPage`.
 */
export async function listPublishedPages(
  tenant: TenantSlug,
): Promise<{ slug: string; updatedAt: string }[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "pages",
    where: { tenant: { equals: tenantId } },
    select: { slug: true, updatedAt: true },
    draft: false,
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return result.docs.map(({ slug, updatedAt }) => ({ slug, updatedAt }));
}

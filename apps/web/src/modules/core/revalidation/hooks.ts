import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, PayloadRequest } from "payload";

import type { Page, SiteSetting } from "../../../payload-types";
import { TENANT_SLUGS, type TenantSlug } from "../tenancy/hosts";
import { cacheTag, SITE_SETTINGS_KEY, WHOLE_COLLECTION } from "./tags";
import { queueRevalidation } from "./task";

/**
 * Editorial hooks of the cms container (01_ARCHITECTURE.md §5.4, Task 3.5b): each change that visitors can see
 * queues a `revalidate` job for the web container of the site concerned. Small on purpose: they name what
 * changed, the worker does the rest.
 */

type TenantRef = Page["tenant"];

/**
 * The site a document belongs to. A system lookup (the hook runs for whoever saved, and the tenant id comes from
 * the saved document), so access is overridden; inside the request's transaction.
 */
async function siteOf(req: PayloadRequest, tenant: TenantRef): Promise<TenantSlug | null> {
  if (tenant === null || tenant === undefined) {
    return null;
  }
  let slug = typeof tenant === "object" ? tenant.slug : undefined;
  if (slug === undefined || slug === null) {
    const id = typeof tenant === "object" ? tenant.id : tenant;
    const record = await req.payload.findByID({
      collection: "tenants",
      id,
      depth: 0,
      overrideAccess: true,
      disableErrors: true,
      req,
    });
    slug = record?.slug;
  }
  return (TENANT_SLUGS as readonly (string | null | undefined)[]).includes(slug)
    ? (slug as TenantSlug)
    : null;
}

/** Tags of a page as visitors may have seen it: none for a page that is not published. */
async function publishedPageTags(req: PayloadRequest, doc: Page | undefined): Promise<string[]> {
  if (doc?._status !== "published") {
    return [];
  }
  const site = await siteOf(req, doc.tenant);
  return site === null
    ? []
    : [cacheTag(site, "pages", doc.slug), cacheTag(site, "pages", WHOLE_COLLECTION)];
}

async function queueUnique(req: PayloadRequest, tags: string[]): Promise<void> {
  if (tags.length > 0) {
    await queueRevalidation(req.payload, [...new Set(tags)], { req });
  }
}

/**
 * A page published, changed, renamed, moved or unpublished: both what visitors saw before and what they will
 * see now are refreshed. Saving a draft of a page that was never published concerns no visitor.
 */
export const revalidatePageAfterChange: CollectionAfterChangeHook<Page> = async ({
  doc,
  previousDoc,
  req,
}) => {
  await queueUnique(req, [
    // Empty on creation (Payload passes an empty object, never undefined).
    ...(await publishedPageTags(req, previousDoc)),
    ...(await publishedPageTags(req, doc)),
  ]);
  return doc;
};

export const revalidatePageAfterDelete: CollectionAfterDeleteHook<Page> = async ({ doc, req }) => {
  await queueUnique(req, await publishedPageTags(req, doc));
  return doc;
};

/** A site's settings changed: everything that shows them on that site is refreshed. */
export const revalidateSiteSettingsAfterChange: CollectionAfterChangeHook<SiteSetting> = async ({
  doc,
  req,
}) => {
  const site = await siteOf(req, doc.tenant);
  await queueUnique(req, site === null ? [] : [cacheTag(site, "site-settings", SITE_SETTINGS_KEY)]);
  return doc;
};

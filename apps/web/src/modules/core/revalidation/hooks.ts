import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeChangeHook,
  PayloadRequest,
} from "payload";

import type { Page, SiteSetting } from "../../../payload-types";
import { TENANT_SLUGS, type TenantSlug } from "../tenancy/hosts";
import { cacheTag, SITE_SETTINGS_KEY, WHOLE_COLLECTION, type RevalidatedCollection } from "./tags";
import { queueRevalidation } from "./task";

/**
 * Editorial hooks of the cms container (01_ARCHITECTURE.md §5.4, Task 3.5b): each change that visitors can see
 * queues a `revalidate` job for the web container of the site concerned. Small on purpose: they name what
 * changed, the worker does the rest.
 */

type TenantRef = Page["tenant"];

/** A document with drafts and its own address on a site: a page, a training, a trainer profile, a news item. */
type PublishedDoc = Pick<Page, "id" | "tenant" | "slug" | "_status"> & {
  /** News only (Task 5.3): the other site lists it too. */
  highlightOnOtherSite?: boolean | null;
};

/** The collections of such documents. */
type PublishedCollection = Exclude<RevalidatedCollection, "site-settings">;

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

/** Tags of a document as visitors may have seen it: none for one that is not published. */
async function publishedTags(
  req: PayloadRequest,
  collection: PublishedCollection,
  doc: PublishedDoc | undefined,
): Promise<string[]> {
  if (doc?._status !== "published") {
    return [];
  }
  const site = await siteOf(req, doc.tenant);
  if (site === null) {
    return [];
  }
  // The other site has its own container and cache: its list is refreshed when it shows this document.
  const listingSites =
    doc.highlightOnOtherSite === true ? TENANT_SLUGS : ([site] satisfies TenantSlug[]);
  return [
    cacheTag(site, collection, doc.slug),
    ...listingSites.map((listing) => cacheTag(listing, collection, WHOLE_COLLECTION)),
  ];
}

async function queueUnique(req: PayloadRequest, tags: string[]): Promise<void> {
  if (tags.length > 0) {
    await queueRevalidation(req.payload, [...new Set(tags)], { req });
  }
}

const liveKey = (collection: PublishedCollection, id: PublishedDoc["id"]): string =>
  `revalidation:live:${collection}:${id}`;

/**
 * Notes what visitors see before a save, for `revalidateAfterChange`. Payload's `previousDoc` is the latest version:
 * once a draft is pending on a published document it is that draft, and unpublishing would look like a change
 * between two drafts that concerns nobody. A system read, inside the request's transaction.
 */
export function rememberLiveBeforeChange(
  collection: PublishedCollection,
): CollectionBeforeChangeHook<PublishedDoc> {
  return async ({ data, originalDoc, req }) => {
    // Latest version published: `previousDoc` already is what visitors see.
    if (originalDoc !== undefined && originalDoc._status !== "published") {
      const { docs } = await req.payload.find({
        collection,
        where: { id: { equals: originalDoc.id } },
        draft: false,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        req,
      });
      req.context[liveKey(collection, originalDoc.id)] = docs[0];
    }
    return data;
  };
}

/**
 * A document published, changed, renamed, moved or unpublished: both what visitors saw before and what they will
 * see now are refreshed. Saving a draft of a document that was never published concerns no visitor.
 * Goes with `rememberLiveBeforeChange` on the same collection.
 */
export function revalidateAfterChange(
  collection: PublishedCollection,
): CollectionAfterChangeHook<PublishedDoc> {
  return async ({ doc, previousDoc, req }) => {
    const key = liveKey(collection, doc.id);
    const live = req.context[key] as PublishedDoc | undefined;
    delete req.context[key];
    await queueUnique(req, [
      // Empty on creation (Payload passes an empty object, never undefined).
      ...(await publishedTags(req, collection, live ?? previousDoc)),
      ...(await publishedTags(req, collection, doc)),
    ]);
    return doc;
  };
}

export function revalidateAfterDelete(
  collection: PublishedCollection,
): CollectionAfterDeleteHook<PublishedDoc> {
  return async ({ doc, req }) => {
    await queueUnique(req, await publishedTags(req, collection, doc));
    return doc;
  };
}

export const rememberLivePageBeforeChange = rememberLiveBeforeChange("pages");
export const revalidatePageAfterChange = revalidateAfterChange("pages");
export const revalidatePageAfterDelete = revalidateAfterDelete("pages");

/** A site's settings changed: everything that shows them on that site is refreshed. */
export const revalidateSiteSettingsAfterChange: CollectionAfterChangeHook<SiteSetting> = async ({
  doc,
  req,
}) => {
  const site = await siteOf(req, doc.tenant);
  await queueUnique(req, site === null ? [] : [cacheTag(site, "site-settings", SITE_SETTINGS_KEY)]);
  return doc;
};

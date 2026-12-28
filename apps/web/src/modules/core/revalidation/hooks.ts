import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeChangeHook,
  PayloadRequest,
} from "payload";

import type { Media, Navigation, Page, Redirect, SiteSetting } from "../../../payload-types";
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
type PublishedCollection = Extract<
  RevalidatedCollection,
  "pages" | "trainings" | "trainer-profiles" | "news"
>;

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

/**
 * The document as visitors see it at this point of the request, or undefined when they do not. Not the hooks' own
 * `previousDoc`: that is the latest version, which is a draft as soon as someone prepares a change. Read as the
 * system, inside the request's transaction.
 */
async function liveDocument(
  req: PayloadRequest,
  collection: PublishedCollection,
  id: PublishedDoc["id"],
): Promise<PublishedDoc | undefined> {
  const { docs } = await req.payload.find({
    collection,
    where: { id: { equals: id } },
    draft: false,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  const doc = docs[0];
  return doc?._status === "published" ? doc : undefined;
}

const liveKey = (collection: PublishedCollection, id: PublishedDoc["id"]): string =>
  `revalidation:live:${collection}:${id}`;

/** Before the save: keeps what visitors see, for `revalidateAfterChange` on the same collection. */
export function rememberLiveBeforeChange(
  collection: PublishedCollection,
): CollectionBeforeChangeHook<PublishedDoc> {
  return async ({ data, operation, originalDoc, req }) => {
    if (operation === "update" && originalDoc !== undefined) {
      // Read first, then store: Payload replaces `req.context` during the read.
      const live = await liveDocument(req, collection, originalDoc.id);
      req.context[liveKey(collection, originalDoc.id)] = live;
    }
    return data;
  };
}

/**
 * A document published, changed, renamed, moved or unpublished: both what visitors saw before and what they will
 * see now are refreshed. Saving a draft concerns no visitor, whether the document is published or not: autosave does
 * it every few seconds. Goes with `rememberLiveBeforeChange` on the same collection.
 */
export function revalidateAfterChange(
  collection: PublishedCollection,
): CollectionAfterChangeHook<PublishedDoc> {
  return async ({ doc, req }) => {
    const key = liveKey(collection, doc.id);
    const before = req.context[key] as PublishedDoc | undefined;
    delete req.context[key];
    if (doc._status !== "published") {
      if (before !== undefined && (await liveDocument(req, collection, doc.id)) === undefined) {
        await queueUnique(req, await publishedTags(req, collection, before));
      }
      return doc;
    }
    await queueUnique(req, [
      ...(await publishedTags(req, collection, before)),
      ...(await publishedTags(req, collection, doc)),
    ]);
    return doc;
  };
}

/** Payload passes the document as visitors saw it, even with a draft pending. */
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

/**
 * Every page of a site carries its site's media tag (content `getPublishedPage`), since any may show the file. The
 * other site shows some of its news with their images (Task 5.3), so its news lists are refreshed too.
 */
async function mediaTags(req: PayloadRequest, doc: Media | undefined): Promise<string[]> {
  const site = await siteOf(req, doc?.tenant);
  return site === null
    ? []
    : [
        cacheTag(site, "media", WHOLE_COLLECTION),
        ...TENANT_SLUGS.filter((other) => other !== site).map((other) =>
          cacheTag(other, "news", WHOLE_COLLECTION),
        ),
      ];
}

/**
 * An image or file changed (new alternative text, replaced file): the pages of its site show the new one. A new
 * file is on no page yet, so it refreshes nothing.
 */
export const revalidateMediaAfterChange: CollectionAfterChangeHook<Media> = async ({
  doc,
  previousDoc,
  operation,
  req,
}) => {
  if (operation === "update") {
    await queueUnique(req, [
      ...(await mediaTags(req, previousDoc)),
      ...(await mediaTags(req, doc)),
    ]);
  }
  return doc;
};

export const revalidateMediaAfterDelete: CollectionAfterDeleteHook<Media> = async ({
  doc,
  req,
}) => {
  await queueUnique(req, await mediaTags(req, doc));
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

/** The header and footer are on every page of the site (Task 5.2). */
export const revalidateNavigationAfterChange: CollectionAfterChangeHook<Navigation> = async ({
  doc,
  req,
}) => {
  const site = await siteOf(req, doc.tenant);
  await queueUnique(req, site === null ? [] : [cacheTag(site, "navigation", WHOLE_COLLECTION)]);
  return doc;
};

/** A site keeps its redirects as one list; one moved to the other site changes both lists. */
async function redirectTags(req: PayloadRequest, doc: Redirect | undefined): Promise<string[]> {
  const site = await siteOf(req, doc?.tenant);
  return site === null ? [] : [cacheTag(site, "redirects", WHOLE_COLLECTION)];
}

export const revalidateRedirectsAfterChange: CollectionAfterChangeHook<Redirect> = async ({
  doc,
  previousDoc,
  req,
}) => {
  await queueUnique(req, [
    ...(await redirectTags(req, previousDoc)),
    ...(await redirectTags(req, doc)),
  ]);
  return doc;
};

export const revalidateRedirectsAfterDelete: CollectionAfterDeleteHook<Redirect> = async ({
  doc,
  req,
}) => {
  await queueUnique(req, await redirectTags(req, doc));
  return doc;
};

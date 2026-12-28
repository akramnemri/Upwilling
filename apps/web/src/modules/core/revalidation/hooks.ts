import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeChangeHook,
  PayloadRequest,
} from "payload";

import type { Media, Navigation, Page, Redirect, SiteSetting } from "../../../payload-types";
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
 * The page as visitors see it at this point of the request, or undefined when they do not. Not the hooks' own
 * `previousDoc`: that is the latest version, which is a draft as soon as someone prepares a change (Task 5.1).
 * Read as the system, inside the request's transaction.
 */
async function publicPage(req: PayloadRequest, id: Page["id"]): Promise<Page | undefined> {
  const page = await req.payload.findByID({
    collection: "pages",
    id,
    draft: false,
    depth: 0,
    overrideAccess: true,
    disableErrors: true,
    req,
  });
  return page?._status === "published" ? page : undefined;
}

const beforeSaveKey = (id: Page["id"]) => `revalidation:page-before-save:${id}`;

/** Before the save: keeps what visitors see, for `revalidatePageAfterChange`. */
export const rememberPublicPage: CollectionBeforeChangeHook<Page> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation === "update" && originalDoc !== undefined) {
    // Read first, then store: Payload replaces `req.context` during the read.
    const page = await publicPage(req, originalDoc.id);
    req.context[beforeSaveKey(originalDoc.id)] = page;
  }
  return data;
};

/**
 * A page published, changed, renamed, moved or unpublished: both what visitors saw before and what they will
 * see now are refreshed. Saving a draft concerns no visitor, whether the page is published or not: autosave does
 * it every few seconds.
 */
export const revalidatePageAfterChange: CollectionAfterChangeHook<Page> = async ({ doc, req }) => {
  const before = req.context[beforeSaveKey(doc.id)] as Page | undefined;
  if (doc._status !== "published") {
    if (before !== undefined && (await publicPage(req, doc.id)) === undefined) {
      await queueUnique(req, await publishedPageTags(req, before));
    }
    return doc;
  }
  await queueUnique(req, [
    ...(await publishedPageTags(req, before)),
    ...(await publishedPageTags(req, doc)),
  ]);
  return doc;
};

export const revalidatePageAfterDelete: CollectionAfterDeleteHook<Page> = async ({ doc, req }) => {
  await queueUnique(req, await publishedPageTags(req, doc));
  return doc;
};

/** Every page of a site carries its site's media tag (content `getPublishedPage`), since any may show the file. */
async function mediaTags(req: PayloadRequest, doc: Media | undefined): Promise<string[]> {
  const site = await siteOf(req, doc?.tenant);
  return site === null ? [] : [cacheTag(site, "media", WHOLE_COLLECTION)];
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

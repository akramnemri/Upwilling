import { TENANT_SLUGS, type TenantSlug } from "../tenancy/hosts";

/**
 * Cache tags shared by the web containers (which tag what they cache) and the cms and worker containers (which
 * name what changed): `<tenant>:<collection>:<key>` (01_ARCHITECTURE.md §5.4, Task 3.5b). The key is a slug, or
 * `*` for the collection as a whole within one site (its list of published pages, for example).
 *
 * Kept free of Node-only imports: the proxy imports this module through core's index.
 */
export const REVALIDATED_COLLECTIONS = [
  "pages",
  "media",
  "site-settings",
  "trainings",
  "trainer-profiles",
  "navigation",
  "redirects",
  "news",
] as const;
export type RevalidatedCollection = (typeof REVALIDATED_COLLECTIONS)[number];

/** The key naming a whole collection within one site. Never a valid slug, so it cannot collide with one. */
export const WHOLE_COLLECTION = "*";

/** The one settings document of a site (`site-settings` has one document per tenant). */
export const SITE_SETTINGS_KEY = "settings";

// Slugs as pages allow them (content PAGE_SLUG_PATTERN), capped so a tag stays far below Next.js' 256 characters.
const KEY_PATTERN = /^(?:\*|[a-z0-9]+(?:-[a-z0-9]+)*)$/;
const MAX_KEY_LENGTH = 120;

export type CacheTag = { tenant: TenantSlug; collection: RevalidatedCollection; key: string };

export function cacheTag(
  tenant: TenantSlug,
  collection: RevalidatedCollection,
  key: string,
): string {
  return `${tenant}:${collection}:${key}`;
}

/** Reads a tag received from another container; null for anything that is not a tag we produce. */
export function parseCacheTag(value: unknown): CacheTag | null {
  if (typeof value !== "string") {
    return null;
  }
  const [tenant, collection, key, ...rest] = value.split(":");
  if (
    rest.length > 0 ||
    tenant === undefined ||
    collection === undefined ||
    key === undefined ||
    !(TENANT_SLUGS as readonly string[]).includes(tenant) ||
    !(REVALIDATED_COLLECTIONS as readonly string[]).includes(collection) ||
    key.length > MAX_KEY_LENGTH ||
    !KEY_PATTERN.test(key)
  ) {
    return null;
  }
  return {
    tenant: tenant as TenantSlug,
    collection: collection as RevalidatedCollection,
    key,
  };
}

/** The internal endpoint of a web container; reachable only over the stack's private network. */
export const INTERNAL_REVALIDATE_PATH = "/api/internal/revalidate";

/**
 * The Host a web container's internal endpoint answers to: its Compose service name. No public proxy ever sends
 * it (Caddy forwards the public host names only), so the endpoint cannot be reached from outside.
 */
export function internalWebHost(site: TenantSlug): string {
  return `web-${site}:3000`;
}

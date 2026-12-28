import { unstable_cache } from "next/cache";

import { normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { cacheTag, SITE_SETTINGS_KEY } from "../revalidation/tags";
import type { TenantSlug } from "../tenancy/hosts";
import { findTenantId } from "../tenancy/tenant-records";
import { FEATURE_DEFAULTS, featuresFromSettings, type SiteFeatures } from "./definitions";

/** Safety net, as for pages (ADR-007, Task 3.5b): cached switches are read again at most an hour later. */
export const SITE_FEATURES_TTL_SECONDS = 3600;

/**
 * The kill switches of one site, straight from the database (Task 3.5c). Throws when the database cannot be read:
 * callers choose what a failure means. The tenant is always the one resolved from the request host.
 *
 * Read as a visitor (no user, access checked): site settings are public values (`read: anyone`).
 */
export async function findSiteFeatures(tenant: TenantSlug): Promise<SiteFeatures> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const result = await payload.find({
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    select: { features: true },
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  return featuresFromSettings(result.docs[0]?.features);
}

function logReadFailure(tenant: TenantSlug, error: unknown): void {
  getLogger().error(
    { operation: "features.read", tenant, err: normalizeError(error) },
    "site features unreadable: each switch falls back to its default",
  );
}

/**
 * The switches as the public pages show them: cached in this web container with the site's settings tag
 * `<site>:site-settings:settings`, which the `site-settings` hook already refreshes through the worker (Task 3.5b).
 * Stale-while-revalidate: the first visit after a change still shows the old state.
 *
 * If the database cannot be read and nothing is cached yet, every switch takes its default (`FEATURE_DEFAULTS`: on for
 * most, off for the ones that must be turned on explicitly). The fallback is returned outside the cache, so a database blip is never kept for an hour; a stale cached value stays served
 * while its refresh fails.
 */
export async function getSiteFeatures(tenant: TenantSlug): Promise<SiteFeatures> {
  try {
    return await unstable_cache(() => findSiteFeatures(tenant), ["core:site-features", tenant], {
      tags: [cacheTag(tenant, "site-settings", SITE_SETTINGS_KEY)],
      revalidate: SITE_FEATURES_TTL_SECONDS,
    })();
  } catch (error) {
    logReadFailure(tenant, error);
    return FEATURE_DEFAULTS;
  }
}

/**
 * The switches as server actions enforce them (plan D6): read from the database at each call, so switching a
 * feature off takes effect at once, even while the page still shows the cached state. Same defaults when the
 * database cannot be read.
 */
export async function currentSiteFeatures(tenant: TenantSlug): Promise<SiteFeatures> {
  try {
    return await findSiteFeatures(tenant);
  } catch (error) {
    logReadFailure(tenant, error);
    return FEATURE_DEFAULTS;
  }
}

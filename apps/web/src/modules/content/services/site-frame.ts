import { unstable_cache } from "next/cache";

import { normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { cacheTag, SITE_SETTINGS_KEY, WHOLE_COLLECTION, type TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import type { LegalDetails } from "../legal-pages";
import { buildSiteChrome, type SiteChromeContent } from "../site-chrome";

/** Safety net, as for pages (ADR-007): read again at most an hour later. */
const SITE_FRAME_TTL_SECONDS = 3600;

/** What surrounds every page of a site: its header, its footer and who publishes it. */
export type SiteFrameContent = { chrome: SiteChromeContent; legal: LegalDetails | null };

/**
 * Straight from the database (Task 5.2). Read as a visitor: a link to an unpublished page stays an id and is left
 * out. The tenant is always the one resolved from the request host.
 */
export async function findSiteFrame(tenant: TenantSlug): Promise<SiteFrameContent> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const ofSite = {
    where: { tenant: { equals: tenantId } },
    limit: 1,
    overrideAccess: false,
  } as const;
  const [navigation, settings] = await Promise.all([
    payload.find({
      collection: "navigation",
      ...ofSite,
      depth: 1,
      // The address is all a link needs, not the whole page.
      populate: { pages: { slug: true } },
    }),
    payload.find({ collection: "site-settings", ...ofSite, depth: 0, select: { legal: true } }),
  ]);
  const legal = settings.docs[0]?.legal ?? null;
  return { chrome: buildSiteChrome(tenant, navigation.docs[0] ?? null, legal), legal };
}

/**
 * The same, cached in this web container: refreshed when the navigation, the settings or any page of the site
 * changes. When the database cannot be read and nothing is cached yet, the default links keep the page usable; the
 * fallback itself is never cached.
 */
export async function getSiteFrame(tenant: TenantSlug): Promise<SiteFrameContent> {
  try {
    return await unstable_cache(() => findSiteFrame(tenant), ["content:site-frame", tenant], {
      tags: [
        cacheTag(tenant, "navigation", WHOLE_COLLECTION),
        cacheTag(tenant, "site-settings", SITE_SETTINGS_KEY),
        cacheTag(tenant, "pages", WHOLE_COLLECTION),
      ],
      revalidate: SITE_FRAME_TTL_SECONDS,
    })();
  } catch (error) {
    getLogger().error(
      { operation: "site-frame.read", tenant, err: normalizeError(error) },
      "navigation unreadable: showing the default links",
    );
    return { chrome: buildSiteChrome(tenant, null, null), legal: null };
  }
}

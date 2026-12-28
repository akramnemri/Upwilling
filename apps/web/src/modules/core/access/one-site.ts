import type { PayloadRequest } from "payload";

import type { TenantSlug } from "../tenancy/hosts";
import { isSuperAdmin, siteIdsWithRole, type SiteRole } from "./roles";

/**
 * For collections that exist on one site only (Task 5.7). They stay tenant-scoped like any other; these helpers let
 * their access rules tell that site's staff from the other's.
 */

// Tenant ids never change once the migration created them.
const siteIds = new Map<TenantSlug, number>();

/** A system lookup of a public fact (which id a site has), made for whoever sends the request. */
export async function siteIdOf(req: PayloadRequest, site: TenantSlug): Promise<number> {
  const known = siteIds.get(site);
  if (known !== undefined) {
    return known;
  }
  const { docs } = await req.payload.find({
    collection: "tenants",
    where: { slug: { equals: site } },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  const record = docs[0];
  if (record === undefined) {
    throw new Error(`tenant '${site}' is missing: run the migrations`);
  }
  siteIds.set(site, record.id);
  return record.id;
}

/** Whether the user holds at least `minimum` on that very site; a super admin always does. */
export async function worksOnSite(
  req: PayloadRequest,
  site: TenantSlug,
  minimum: SiteRole,
): Promise<boolean> {
  if (isSuperAdmin(req.user)) {
    return true;
  }
  const ids = siteIdsWithRole(req.user, minimum);
  return ids.length > 0 && ids.includes(await siteIdOf(req, site));
}

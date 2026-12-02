import { getPayloadClient } from "../../../lib/payload-client";
import type { TenantSlug } from "./hosts";

// Tenant ids never change once the migration created them, so each process looks them up once.
const tenantIdCache = new Map<TenantSlug, number>();

/**
 * The database id of a site's tenant record (Task 3.2). Content services filter by this id: visitors may not
 * query through the tenant relationship (`tenant.slug`), since they have no access to the tenants collection.
 */
export async function findTenantId(tenant: TenantSlug): Promise<number> {
  const cached = tenantIdCache.get(tenant);
  if (cached !== undefined) {
    return cached;
  }
  const payload = await getPayloadClient();
  // System lookup, not done for a user: the slug comes from the host map, and an id reveals nothing.
  const result = await payload.find({
    collection: "tenants",
    where: { slug: { equals: tenant } },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  });
  const record = result.docs[0];
  if (record === undefined) {
    throw new Error(`tenant '${tenant}' is missing: run the migrations`);
  }
  tenantIdCache.set(tenant, record.id);
  return record.id;
}

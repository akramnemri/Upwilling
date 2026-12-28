import { unstable_cache } from "next/cache";
import { notFound, permanentRedirect, redirect } from "next/navigation";

import { getPayloadClient } from "../../../lib/payload-client";
import { cacheTag, WHOLE_COLLECTION, type TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import { normalizeRedirectPath } from "../redirect-rules";

const REDIRECTS_TTL_SECONDS = 3600;

export type SiteRedirect = { from: string; to: string; permanent: boolean };

/** Every redirect of one site, read as a visitor (Task 5.2). */
export async function findRedirects(tenant: TenantSlug): Promise<SiteRedirect[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const { docs } = await payload.find({
    collection: "redirects",
    where: { tenant: { equals: tenantId } },
    select: { from: true, to: true, permanent: true },
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return docs.map(({ from, to, permanent }) => ({ from, to, permanent: permanent ?? true }));
}

/**
 * Sends the visitor to the new address of `path`, if the site has a redirect for it. The whole list is one cache
 * entry, so random addresses cannot fill the container's cache.
 */
export async function followRedirect(tenant: TenantSlug, path: string): Promise<void> {
  const from = normalizeRedirectPath(path);
  if (from === null) {
    return;
  }
  const redirects = await unstable_cache(
    () => findRedirects(tenant),
    ["content:redirects", tenant],
    {
      tags: [cacheTag(tenant, "redirects", WHOLE_COLLECTION)],
      revalidate: REDIRECTS_TTL_SECONDS,
    },
  )();
  const found = redirects.find((candidate) => candidate.from === from);
  if (found !== undefined) {
    // 308 or 307. Both end the rendering here.
    (found.permanent ? permanentRedirect : redirect)(found.to);
  }
}

/** For a public route that has nothing at `path`: its redirect if there is one, "not found" otherwise. */
export async function redirectOrNotFound(tenant: TenantSlug, path: string): Promise<never> {
  await followRedirect(tenant, path);
  notFound();
}

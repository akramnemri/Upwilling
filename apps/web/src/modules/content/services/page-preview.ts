import type { TypedUser } from "payload";

import { getPayloadClient } from "../../../lib/payload-client";
import type { Page } from "../../../payload-types";
import { isContentStaff, type TenantSlug } from "../../core";

export type PagePreview = { page: Page; site: TenantSlug };

// Fits PostgreSQL's integer: a longer number would be a database error instead of "not found".
const PAGE_ID_PATTERN = /^[1-9]\d{0,8}$/;

/**
 * The latest version of a page, draft included, for its preview (Task 5.1), or null. Read with the rights of
 * `user`: the multi-tenant plugin keeps staff to the pages of their sites. A visitor, an account without content
 * rights and a page of another site all get the same null, so the answer never tells whether a draft exists.
 */
export async function findPagePreview(
  user: TypedUser | null,
  rawId: string,
): Promise<PagePreview | null> {
  if (user === null || !isContentStaff(user) || !PAGE_ID_PATTERN.test(rawId)) {
    return null;
  }
  const payload = await getPayloadClient();
  const page = await payload.findByID({
    collection: "pages",
    id: Number(rawId),
    draft: true,
    depth: 1,
    user,
    overrideAccess: false,
    disableErrors: true,
  });
  // The site is the page's own, populated with the user's rights: no access to the site, no preview.
  return page !== null && typeof page.tenant === "object" && page.tenant !== null
    ? { page, site: page.tenant.slug }
    : null;
}

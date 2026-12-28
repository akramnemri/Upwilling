import { normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import type { Page } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { HOME_PAGE_SLUG } from "../page-rules";
import { getPublishedPage } from "./cached-pages";

/**
 * The published home page of a site, or null: `/` then shows "under construction" (Task 5.1). A database that does
 * not answer is logged and gives null too: the site's address keeps answering, as it did before pages existed.
 */
export async function getHomePage(tenant: TenantSlug): Promise<Page | null> {
  try {
    return await getPublishedPage(tenant, HOME_PAGE_SLUG);
  } catch (error) {
    getLogger().error(
      { operation: "home-page.read", tenant, err: normalizeError(error) },
      "home page unreadable: showing under construction",
    );
    return null;
  }
}

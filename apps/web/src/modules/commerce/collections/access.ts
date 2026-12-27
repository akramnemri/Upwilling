import type { CollectionConfig } from "payload";

import { nobody, siteRole } from "../../core";

/**
 * Commerce records hold customers' personal data and money: only the site's managers read them, and nobody writes
 * them through the admin or the API. Every change goes through this module's services, which run as the system
 * after checking the acting user themselves.
 */
export const commerceAccess = {
  read: siteRole("manager"),
  create: nobody,
  update: nobody,
  delete: nobody,
} satisfies CollectionConfig["access"];

export const COMMERCE_GROUP = "Ventes";

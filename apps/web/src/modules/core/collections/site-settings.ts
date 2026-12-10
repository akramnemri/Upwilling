import type { CollectionConfig } from "payload";

import { anyone, hiddenFromNonStaff, nobody, siteRole, superAdminOnly } from "../access";
import { revalidateSiteSettingsAfterChange } from "../revalidation/hooks";

/**
 * Settings of one site (01_ARCHITECTURE.md §6, Task 3.2): one document per tenant (multi-tenant plugin,
 * `isGlobal`). Only public values belong here; secrets are environment variables, never stored in the database.
 * Logos, legal entity details and feature flags join later (Tasks 3.5, 5.2).
 */
export const SiteSettings: CollectionConfig = {
  slug: "site-settings",
  labels: { singular: "Réglages du site", plural: "Réglages des sites" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "siteName",
    description: "Nom et coordonnées du site affichés aux visiteurs.",
  },
  access: {
    // Public values only: the sites show them to every visitor.
    read: anyone,
    // One document per site, created once (seed or super admin); the site's managers keep it up to date.
    create: superAdminOnly,
    update: siteRole("manager"),
    // One document per site, always present: it can be edited, never deleted.
    delete: nobody,
  },
  // Cached by the sites (Task 3.5b): a change refreshes them through the worker.
  hooks: { afterChange: [revalidateSiteSettingsAfterChange] },
  fields: [
    {
      name: "siteName",
      label: "Nom du site",
      type: "text",
      required: true,
      localized: true,
    },
    {
      name: "contactEmail",
      label: "Adresse de contact",
      type: "email",
    },
  ],
};

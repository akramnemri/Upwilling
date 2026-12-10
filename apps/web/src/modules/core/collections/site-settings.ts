import type { CollectionConfig } from "payload";

import { SITE_FEATURES, FEATURE_COPY } from "../features/definitions";
import { anyone, hiddenFromNonStaff, nobody, siteRole, superAdminOnly } from "../access";
import { revalidateSiteSettingsAfterChange } from "../revalidation/hooks";

/**
 * Settings of one site (01_ARCHITECTURE.md §6, Task 3.2): one document per tenant (multi-tenant plugin,
 * `isGlobal`). Only public values belong here; secrets are environment variables, never stored in the database.
 * Holds the site's kill switches (« Interrupteurs », Task 3.5c). Logos and legal entity details join later
 * (Task 5.2).
 */
export const SiteSettings: CollectionConfig = {
  slug: "site-settings",
  labels: { singular: "Réglages du site", plural: "Réglages des sites" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "siteName",
    description:
      "Nom et coordonnées du site affichés aux visiteurs, et interrupteurs des fonctions du site.",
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
    {
      // Kill switches (01_ARCHITECTURE.md §10.7): the site's managers turn a feature off when it misbehaves.
      name: "features",
      label: "Interrupteurs",
      type: "group",
      admin: {
        description:
          "Décochez une case pour couper la fonction sur ce site : les visiteurs voient un message à la place. " +
          "Le changement apparaît sur le site à la deuxième visite.",
      },
      fields: SITE_FEATURES.map((feature) => ({
        name: feature,
        label: FEATURE_COPY[feature].label,
        type: "checkbox" as const,
        defaultValue: true,
      })),
    },
  ],
};

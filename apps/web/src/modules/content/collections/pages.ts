import type { CollectionConfig } from "payload";

import { contentStaff, hiddenFromNonStaff, publishedOrContentStaff, siteRole } from "../../core";
import {
  rememberLivePageBeforeChange,
  revalidatePageAfterChange,
  revalidatePageAfterDelete,
} from "../../core/payload";

/** URL part of a page: lowercase letters, digits and single hyphens (`a-propos`, `mentions-legales`). */
export const PAGE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A page of one site (Task 3.2, minimal): tenant-scoped by the multi-tenant plugin, so each site has its own
 * pages and an editor only sees the pages of their sites. The page builder (Task 5.1) adds blocks and SEO.
 */
export const Pages: CollectionConfig = {
  slug: "pages",
  labels: { singular: "Page", plural: "Pages" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "title",
    defaultColumns: ["title", "slug", "_status", "updatedAt"],
    description: "Pages du site sélectionné. Une page n'est visible qu'une fois publiée.",
  },
  // Editorial rule (02_CODING_STANDARDS.md §3): drafts, versions, explicit publication.
  versions: { drafts: true },
  access: {
    // Visitors, trainers and public accounts read published pages only; staff read the drafts of their sites.
    read: publishedOrContentStaff,
    // Editors and managers write (and publish) the pages of their sites; the multi-tenant plugin refuses a page
    // in, or moved to, a site the user does not work on. Deleting is for managers (Task 3.3 plan, D1).
    create: contentStaff,
    update: siteRole("editor"),
    delete: siteRole("manager"),
    // Draft history: staff only (the plugin keeps them to their sites' versions).
    readVersions: contentStaff,
  },
  // The sites cache published pages (Task 3.5b): each visible change refreshes them through the worker.
  hooks: {
    beforeChange: [rememberLivePageBeforeChange],
    afterChange: [revalidatePageAfterChange],
    afterDelete: [revalidatePageAfterDelete],
  },
  // A slug is unique within its site: both sites may have their own `a-propos`.
  indexes: [{ fields: ["tenant", "slug"], unique: true }],
  fields: [
    {
      name: "title",
      label: "Titre",
      type: "text",
      required: true,
      localized: true,
    },
    {
      name: "slug",
      label: "Adresse",
      type: "text",
      required: true,
      index: true,
      admin: { description: "Partie de l'adresse après le nom du site, par exemple « a-propos »." },
      validate: (value: unknown) =>
        typeof value === "string" && PAGE_SLUG_PATTERN.test(value)
          ? true
          : "Lettres minuscules, chiffres et tirets uniquement (par exemple « a-propos »).",
    },
    {
      name: "content",
      label: "Contenu",
      type: "richText",
      localized: true,
    },
  ],
};

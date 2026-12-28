import type { CollectionConfig } from "payload";

import { anyone, contentStaff, hiddenFromNonStaff, siteRole } from "../../core";
import { revalidateMediaAfterChange, revalidateMediaAfterDelete } from "../../core/payload";

/**
 * Public images and files of one site (logos, photos, illustrations), tenant-scoped since Task 5.1. Stored on R2's
 * public bucket when configured, in MEDIA_DIR otherwise (ADR-008). Private files (invoices, CVs, course materials)
 * never go here: they get their own collection on the private bucket.
 */
export const Media: CollectionConfig = {
  slug: "media",
  labels: { singular: "Média", plural: "Médias" },
  admin: {
    hidden: hiddenFromNonStaff,
    description: "Images et fichiers publics du site sélectionné, visibles par tous les visiteurs.",
  },
  access: {
    // Public by nature: these files are shown on the public sites.
    read: anyone,
    // Same rights as pages: editors add and change the files of their sites, managers delete them. The multi-tenant
    // plugin keeps everyone to their sites. A file uploaded before Task 5.1 has no site: only a super admin sees
    // it, and gives it one.
    create: contentStaff,
    update: siteRole("editor"),
    delete: siteRole("manager"),
  },
  // Cached pages show these files and their alternative text (Task 3.5b).
  hooks: {
    afterChange: [revalidateMediaAfterChange],
    afterDelete: [revalidateMediaAfterDelete],
  },
  upload: {
    // Images and PDFs only; other types are refused at upload.
    mimeTypes: ["image/*", "application/pdf"],
    // Made once, at upload, in the cms container: visitors never download the photo as it left the camera.
    imageSizes: [
      {
        name: "large",
        width: 1280,
        withoutEnlargement: true,
        formatOptions: { format: "webp", options: { quality: 80 } },
      },
      // Social networks: 1200 × 630, in a format all of them read.
      {
        name: "share",
        width: 1200,
        height: 630,
        withoutEnlargement: false,
        formatOptions: { format: "jpeg", options: { quality: 80 } },
      },
    ],
    // A file is replaced rarely: browsers may keep it for an hour.
    modifyResponseHeaders: ({ headers }) => {
      headers.set("Cache-Control", "public, max-age=3600");
      return headers;
    },
  },
  fields: [
    {
      name: "alt",
      label: "Texte alternatif",
      type: "text",
      required: true,
      // Localized (ADR-014): the alternative text is page content and will need an English version.
      localized: true,
      admin: {
        description: "Décrit l'image pour les personnes qui ne la voient pas (accessibilité).",
      },
    },
  ],
};

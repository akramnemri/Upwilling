import type { CollectionConfig } from "payload";

import { anyone, contentStaff, hiddenFromNonStaff, superAdminOnly } from "../../core";

/**
 * Public images and files (logos, photos, illustrations). Stored on R2's public bucket when configured,
 * in MEDIA_DIR otherwise (ADR-008). Private files (invoices, CVs, course materials) never go here:
 * they get their own collection on the private bucket.
 */
export const Media: CollectionConfig = {
  slug: "media",
  labels: { singular: "Média", plural: "Médias" },
  admin: {
    hidden: hiddenFromNonStaff,
    description: "Images et fichiers publics, visibles par tous les visiteurs des sites.",
  },
  access: {
    // Public by nature: these files are shown on the public sites.
    read: anyone,
    // Not tenant-scoped until the page builder (Task 5.1): any content staff may add or edit a file, and only a
    // super admin deletes one, since a file may be used by either site (supervisor, Task 3.3 plan, D3).
    create: contentStaff,
    update: contentStaff,
    delete: superAdminOnly,
  },
  upload: {
    // Images and PDFs only; other types are refused at upload.
    mimeTypes: ["image/*", "application/pdf"],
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

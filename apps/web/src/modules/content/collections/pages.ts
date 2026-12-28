import type { CollectionConfig } from "payload";

import { contentStaff, hiddenFromNonStaff, publishedOrContentStaff, siteRole } from "../../core";
import {
  rememberLivePageBeforeChange,
  revalidatePageAfterChange,
  revalidatePageAfterDelete,
} from "../../core/payload";
import { PAGE_BLOCKS } from "../blocks/definitions";
import { imageField, textareaField, textField } from "../blocks/fields";
import { layoutProblem } from "../blocks/layout-rules";
import { HOME_PAGE_SLUG, pagePreviewPath } from "../page-rules";
import { refuseDuplicateAddress, validatePageAddress } from "./page-address";

/**
 * A page of one site (Task 3.2): tenant-scoped by the multi-tenant plugin, so each site has its own pages and an
 * editor only sees the pages of their sites. Built from blocks, with a preview of the draft (Task 5.1).
 */
export const Pages: CollectionConfig = {
  slug: "pages",
  labels: { singular: "Page", plural: "Pages" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "title",
    defaultColumns: ["title", "slug", "_status", "updatedAt"],
    description:
      "Pages du site sélectionné. Une page n'est visible qu'une fois publiée. La page d'accueil est la page " +
      `dont l'adresse est « ${HOME_PAGE_SLUG} ».`,
    // Both open the preview on this same admin address, with the editor's own session (services/page-preview.ts).
    preview: (doc) => pagePreviewPath(doc.id),
    livePreview: {
      url: ({ data }) => pagePreviewPath(data.id),
      breakpoints: [
        { name: "telephone", label: "Téléphone", width: 375, height: 812 },
        { name: "ordinateur", label: "Ordinateur", width: 1280, height: 800 },
      ],
    },
  },
  // Editorial rule (02_CODING_STANDARDS.md §3): drafts, versions, explicit publication.
  // Autosave keeps the draft (never the published page) up to date, which is what refreshes the live preview.
  versions: {
    drafts: { autosave: { interval: 1500, showSaveDraftButton: true } },
    maxPerDoc: 50,
  },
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
    beforeChange: [refuseDuplicateAddress, rememberLivePageBeforeChange],
    afterChange: [revalidatePageAfterChange],
    afterDelete: [revalidatePageAfterDelete],
  },
  // A slug is unique within its site: both sites may have their own `a-propos`.
  indexes: [{ fields: ["tenant", "slug"], unique: true }],
  fields: [
    {
      type: "tabs",
      tabs: [
        {
          label: "Contenu",
          fields: [
            {
              name: "title",
              label: "Titre",
              type: "text",
              required: true,
              localized: true,
              admin: {
                description:
                  "Affiché en haut de la page, sauf si elle commence par un bandeau d'ouverture.",
              },
            },
            {
              // The only content of a page before the page builder: kept, so existing pages are unchanged.
              name: "content",
              label: "Texte d'introduction",
              type: "richText",
              localized: true,
              admin: { description: "Facultatif. Affiché avant les blocs." },
            },
            {
              name: "layout",
              label: "Blocs",
              type: "blocks",
              labels: { singular: "Bloc", plural: "Blocs" },
              // The whole list per language (ADR-014): an English page may have other blocks than the French one.
              localized: true,
              blocks: PAGE_BLOCKS,
              admin: {
                initCollapsed: true,
                description:
                  "Ajoutez des blocs, déplacez-les avec la poignée. L'aperçu se met à jour après chaque pause.",
              },
              validate: (value: unknown) => layoutProblem(value) ?? true,
            },
          ],
        },
        {
          label: "Référencement",
          description: "Ce que montrent les moteurs de recherche et les réseaux sociaux.",
          fields: [
            {
              name: "seo",
              label: "Référencement",
              type: "group",
              fields: [
                {
                  ...textField("title", "Titre dans les résultats de recherche", {
                    help: "Facultatif, 70 caractères au maximum. Par défaut : le titre de la page et le nom du site.",
                    maxLength: 70,
                  }),
                  localized: true,
                },
                {
                  ...textareaField("description", "Description", {
                    help: "Facultatif, 200 caractères au maximum. Une ou deux phrases qui donnent envie d'ouvrir la page.",
                  }),
                  maxLength: 200,
                  localized: true,
                },
                imageField(
                  "image",
                  "Image de partage",
                  "Facultatif. Affichée quand la page est partagée sur un réseau social. Idéalement 1200 × 630 pixels.",
                ),
              ],
            },
          ],
        },
      ],
    },
    {
      name: "slug",
      label: "Adresse",
      type: "text",
      required: true,
      index: true,
      admin: {
        position: "sidebar",
        description:
          `Partie de l'adresse après le nom du site, par exemple « a-propos ». « ${HOME_PAGE_SLUG} » : ` +
          "la page d'accueil du site. Pour remplacer le modèle d'une page légale du pied de page, reprenez son " +
          "adresse, par exemple « mentions-legales ».",
      },
      validate: validatePageAddress,
      // « Dupliquer » would otherwise be refused: two pages cannot share an address.
      hooks: {
        beforeDuplicate: [
          ({ value }: { value?: unknown }) =>
            typeof value === "string" ? `${value}-copie` : value,
        ],
      },
    },
  ],
};

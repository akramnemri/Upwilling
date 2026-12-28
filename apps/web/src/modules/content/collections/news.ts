import {
  BlockquoteFeature,
  BoldFeature,
  HeadingFeature,
  InlineToolbarFeature,
  ItalicFeature,
  lexicalEditor,
  LinkFeature,
  OrderedListFeature,
  ParagraphFeature,
  UnorderedListFeature,
} from "@payloadcms/richtext-lexical";
import type { CollectionConfig, FieldAccess } from "payload";

import type { News as NewsArticle } from "../../../payload-types";
import {
  contentStaff,
  hiddenFromNonStaff,
  isSuperAdmin,
  publishedOrContentStaff,
  siteIdsWithRole,
  siteRole,
} from "../../core";
import {
  rememberLiveBeforeChange,
  revalidateAfterChange,
  revalidateAfterDelete,
} from "../../core/payload";
import { imageField } from "../blocks/fields";
import { isNewsSlug, NEWS_SLUG_MAX_LENGTH } from "../news";
import { refuseDuplicateNewsAddress } from "./page-address";

const SUMMARY_MAX_LENGTH = 300;

/**
 * Showing an article on the other site is decided by a manager of the article's own site: an editor may be a
 * volunteer, and the other site belongs to another organisation (provisional, docs/modules/news.md). Payload
 * ignores the value sent by anyone else and keeps the saved one.
 */
const managersOfItsSite: FieldAccess<NewsArticle> = ({ req, doc, data }) => {
  if (isSuperAdmin(req.user)) {
    return true;
  }
  const tenant = doc?.tenant ?? data?.tenant;
  const id = typeof tenant === "object" ? tenant?.id : tenant;
  const managed = siteIdsWithRole(req.user, "manager");
  if (id === undefined || id === null) {
    // The admin asks before a new article has a site: yes for a manager of every site they work on.
    return managed.length > 0 && managed.length === siteIdsWithRole(req.user, "editor").length;
  }
  // The admin may send the id as text.
  return managed.some((siteId) => String(siteId) === String(id));
};

/** Text with simple formatting (ADR-009: an explicit list of features, no raw HTML), under the article's title. */
const articleEditor = lexicalEditor({
  features: [
    ParagraphFeature(),
    HeadingFeature({ enabledHeadingSizes: ["h2", "h3"] }),
    BoldFeature(),
    ItalicFeature(),
    UnorderedListFeature(),
    OrderedListFeature(),
    BlockquoteFeature(),
    // Addresses only: a link to a CMS document would need its address resolved at display time.
    LinkFeature({ enabledCollections: [] }),
    InlineToolbarFeature(),
  ],
});

/**
 * News of one site (Task 5.3, CB-05), reused by the academy's blog (Task 6.4). Tenant-scoped by the multi-tenant
 * plugin: staff see and edit the articles of their sites only, highlighted on the other site or not.
 */
export const News: CollectionConfig = {
  slug: "news",
  labels: { singular: "Actualité", plural: "Actualités" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "title",
    defaultColumns: ["title", "publishedOn", "featured", "highlightOnOtherSite", "_status"],
    description:
      "Actualités du site sélectionné. Une actualité n’est visible sur le site qu’une fois publiée.",
  },
  defaultSort: "-publishedOn",
  versions: { drafts: true },
  // Same rights as pages (Task 3.3): editors write and publish, managers delete.
  access: {
    read: publishedOrContentStaff,
    create: contentStaff,
    update: siteRole("editor"),
    delete: siteRole("manager"),
    readVersions: contentStaff,
  },
  hooks: {
    beforeChange: [refuseDuplicateNewsAddress, rememberLiveBeforeChange("news")],
    afterChange: [revalidateAfterChange("news")],
    afterDelete: [revalidateAfterDelete("news")],
  },
  indexes: [{ fields: ["tenant", "slug"], unique: true }],
  fields: [
    { name: "title", label: "Titre", type: "text", required: true, localized: true },
    {
      name: "slug",
      label: "Adresse",
      type: "text",
      required: true,
      index: true,
      admin: {
        description:
          "Fin de l’adresse de la page, après « /actualites/ », par exemple « assemblee-generale-2027 ». " +
          "Évitez de la changer après la publication : les anciens liens ne marcheraient plus.",
      },
      validate: (value: unknown) =>
        isNewsSlug(value)
          ? true
          : `Lettres minuscules, chiffres et tirets uniquement, ${NEWS_SLUG_MAX_LENGTH} caractères au plus.`,
    },
    {
      name: "summary",
      label: "Résumé",
      type: "textarea",
      required: true,
      localized: true,
      maxLength: SUMMARY_MAX_LENGTH,
      admin: {
        description: `Une ou deux phrases, affichées dans la liste (${SUMMARY_MAX_LENGTH} caractères au plus).`,
      },
    },
    imageField(
      "image",
      "Image",
      "Facultatif. En haut de l’actualité, et sur sa carte dans la liste, où elle est recadrée. Idéalement 1200 × 630 pixels.",
    ),
    {
      name: "content",
      label: "Texte",
      type: "richText",
      required: true,
      localized: true,
      editor: articleEditor,
    },
    {
      name: "publishedOn",
      label: "Date affichée",
      type: "date",
      required: true,
      index: true,
      defaultValue: () => new Date().toISOString(),
      admin: {
        position: "sidebar",
        date: { pickerAppearance: "dayOnly", displayFormat: "dd/MM/yyyy" },
        description:
          "Les plus récentes d’abord. Une date future ne retarde pas la publication : l’actualité est visible dès que vous la publiez.",
      },
    },
    {
      name: "featured",
      label: "À la une",
      type: "checkbox",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description: "Placée en tête de la liste, avant les autres, tant que la case est cochée.",
      },
    },
    {
      name: "highlightOnOtherSite",
      label: "Montrer aussi sur l’autre site",
      type: "checkbox",
      defaultValue: false,
      access: { create: managersOfItsSite, update: managersOfItsSite },
      // A copy is a new article: a manager decides again.
      hooks: { beforeDuplicate: [() => false] },
      admin: {
        position: "sidebar",
        description:
          "L’autre site affiche le titre, le résumé et l’image, avec un lien vers l’actualité sur ce site. Réservé aux responsables.",
      },
    },
  ],
};

import {
  BlockquoteFeature,
  BlocksFeature,
  BoldFeature,
  FixedToolbarFeature,
  HeadingFeature,
  InlineCodeFeature,
  InlineToolbarFeature,
  ItalicFeature,
  lexicalEditor,
  OrderedListFeature,
  ParagraphFeature,
  UnorderedListFeature,
} from "@payloadcms/richtext-lexical";
import type { Block, FilterOptions, UploadField, Where } from "payload";

import { safeLinkFeature } from "../content/payload";
import { CALLOUT_KINDS, CODE_LANGUAGES, COURSE_IMAGE_TYPES } from "./definitions";
import { parseVideoLink, VIDEO_LINK_ERROR } from "./video-link";

/** The files of the lesson's course. Only helps the choice: the rule itself is in hooks.ts (`filesOfSameCourse`). */
function courseFileField(description: string, only?: Where): UploadField {
  const filterOptions: FilterOptions = ({ data }) => {
    const course: unknown = (data as { course?: unknown } | undefined)?.course;
    const conditions = [
      ...(typeof course === "number" ? [{ course: { equals: course } }] : []),
      ...(only === undefined ? [] : [only]),
    ];
    return conditions.length === 0 ? true : { and: conditions };
  };
  return {
    name: "file",
    label: "Fichier",
    type: "upload",
    relationTo: "course-files",
    required: true,
    filterOptions,
    admin: { description },
  };
}

/**
 * Code is typed in a plain text area on purpose: Payload's own code editor downloads its program from a public CDN
 * (cdn.jsdelivr.net) each time it opens. What is stored would be the same with it.
 */
const codeBlock: Block = {
  slug: "code",
  interfaceName: "LessonCodeBlock",
  labels: { singular: "Code", plural: "Codes" },
  fields: [
    {
      type: "row",
      fields: [
        {
          name: "language",
          label: "Langage",
          type: "select",
          required: true,
          defaultValue: "c",
          options: [...CODE_LANGUAGES],
        },
        { name: "filename", label: "Nom du fichier (facultatif)", type: "text", maxLength: 100 },
      ],
    },
    {
      name: "code",
      label: "Code",
      type: "textarea",
      required: true,
      admin: { className: "lesson-code", rows: 10 },
    },
  ],
};

const calloutBlock: Block = {
  slug: "callout",
  interfaceName: "LessonCalloutBlock",
  labels: { singular: "Encadré", plural: "Encadrés" },
  fields: [
    {
      name: "kind",
      label: "Type",
      type: "select",
      required: true,
      defaultValue: "info",
      options: [...CALLOUT_KINDS],
    },
    { name: "text", label: "Texte", type: "textarea", required: true },
  ],
};

const figureBlock: Block = {
  slug: "figure",
  interfaceName: "LessonFigureBlock",
  labels: { singular: "Image", plural: "Images" },
  fields: [
    courseFileField("Une image (PNG, JPEG ou WebP) des fichiers de ce cours.", {
      mimeType: { in: [...COURSE_IMAGE_TYPES] },
    }),
    {
      name: "alt",
      label: "Texte alternatif",
      type: "text",
      required: true,
      admin: {
        description: "Décrit l’image pour les personnes qui ne la voient pas (accessibilité).",
      },
    },
    { name: "caption", label: "Légende (facultative)", type: "text" },
  ],
};

const videoBlock: Block = {
  slug: "video",
  interfaceName: "LessonVideoBlock",
  labels: { singular: "Lien vers une vidéo", plural: "Liens vers des vidéos" },
  fields: [
    { name: "title", label: "Titre de la vidéo", type: "text", required: true },
    {
      name: "url",
      label: "Adresse de la vidéo",
      type: "text",
      required: true,
      admin: { description: "YouTube ou Vimeo. La vidéo s’ouvre dans un nouvel onglet." },
      validate: (value: unknown) => (parseVideoLink(value) === null ? VIDEO_LINK_ERROR : true),
    },
  ],
};

const resourceBlock: Block = {
  slug: "resource",
  interfaceName: "LessonResourceBlock",
  labels: { singular: "Fichier à télécharger", plural: "Fichiers à télécharger" },
  fields: [
    courseFileField("Un fichier de ce cours : PDF, archive ZIP ou image."),
    { name: "label", label: "Texte du lien", type: "text", required: true },
  ],
};

/** Placeholder only (ADR-015): no link, no address, no integration. */
const vlabBlock: Block = {
  slug: "vlab",
  interfaceName: "LessonVlabBlock",
  labels: { singular: "Travaux pratiques VLAB (bientôt)", plural: "Travaux pratiques VLAB" },
  fields: [
    {
      name: "title",
      label: "Titre",
      type: "text",
      required: true,
      admin: {
        description: "Réserve l’emplacement : la leçon affiche « pas encore disponible ».",
      },
    },
  ],
};

/** What a trainer may put in a lesson, besides text. */
const LESSON_BLOCKS = [codeBlock, calloutBlock, figureBlock, videoBlock, resourceBlock, vlabBlock];

/** The name of a block in the « / » menu. */
export function lessonBlockLabel(slug: string): string {
  const label = LESSON_BLOCKS.find((block) => block.slug === slug)?.labels?.singular;
  return typeof label === "string" ? label : slug;
}

/**
 * Lesson content (01_ARCHITECTURE.md §12): an explicit whitelist of features and blocks, no raw HTML. Headings start
 * at level 2, under the lesson's title. A new block needs its Markdown
 * form too (markdown/format.ts): the export reports the blocks it does not know.
 */
export const lessonEditor = lexicalEditor({
  features: [
    ParagraphFeature(),
    HeadingFeature({ enabledHeadingSizes: ["h2", "h3"] }),
    BoldFeature(),
    ItalicFeature(),
    InlineCodeFeature(),
    safeLinkFeature(),
    UnorderedListFeature(),
    OrderedListFeature(),
    BlockquoteFeature(),
    BlocksFeature({ blocks: LESSON_BLOCKS }),
    FixedToolbarFeature(),
    InlineToolbarFeature(),
  ],
});

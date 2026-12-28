import {
  BoldFeature,
  HeadingFeature,
  InlineToolbarFeature,
  ItalicFeature,
  lexicalEditor,
  OrderedListFeature,
  ParagraphFeature,
  UnorderedListFeature,
} from "@payloadcms/richtext-lexical";
import type { TextField } from "payload";

import { isSlug, MAX_SLUG_LENGTH } from "../slug";

/** The address of a document. Unique within the site: see each collection's index. */
export function slugField(description: string): TextField {
  return {
    name: "slug",
    label: "Adresse",
    type: "text",
    required: true,
    index: true,
    admin: { description },
    validate: (value: unknown) =>
      isSlug(value)
        ? true
        : `Lettres minuscules, chiffres et tirets uniquement, ${MAX_SLUG_LENGTH} caractères au plus.`,
  };
}

/**
 * Text with simple formatting (ADR-009: an explicit list of features, no raw HTML). Headings start at level 3:
 * the page itself gives each text its level 2 title.
 */
export const simpleTextEditor = lexicalEditor({
  features: [
    ParagraphFeature(),
    HeadingFeature({ enabledHeadingSizes: ["h3", "h4"] }),
    BoldFeature(),
    ItalicFeature(),
    UnorderedListFeature(),
    OrderedListFeature(),
    InlineToolbarFeature(),
  ],
});

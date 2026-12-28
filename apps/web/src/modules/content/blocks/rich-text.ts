import {
  BlockquoteFeature,
  BoldFeature,
  FixedToolbarFeature,
  HeadingFeature,
  InlineToolbarFeature,
  ItalicFeature,
  lexicalEditor,
  LinkFeature,
  OrderedListFeature,
  ParagraphFeature,
  UnorderedListFeature,
} from "@payloadcms/richtext-lexical";

import { isSafeHref } from "../page-rules";
import { HREF_ERROR } from "./link-help";

/**
 * Rich text inside a block (01_ARCHITECTURE.md §12: an explicit whitelist, no raw HTML). Headings start at level 3,
 * under the block's own title (level 2), so the page keeps a correct outline.
 */
export const blockRichText = lexicalEditor({
  features: [
    ParagraphFeature(),
    HeadingFeature({ enabledHeadingSizes: ["h3", "h4"] }),
    BoldFeature(),
    ItalicFeature(),
    UnorderedListFeature(),
    OrderedListFeature(),
    BlockquoteFeature(),
    LinkFeature({
      // Addresses only, as in every other link of a page.
      enabledCollections: [],
      fields: ({ defaultFields }) =>
        defaultFields.map((field) =>
          "name" in field && field.name === "url" && field.type === "text"
            ? {
                ...field,
                validate: (value: unknown) => (isSafeHref(value) ? true : HREF_ERROR),
              }
            : field,
        ),
    }),
    FixedToolbarFeature(),
    InlineToolbarFeature(),
  ],
});

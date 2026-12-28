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
import type { DateField, NumberField, TextField } from "payload";

import { MAX_REDUCTION_PERCENT } from "../company-orders/amounts";
import { SESSION_TIME_ZONE } from "../sessions/session-dates";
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

/** Typed and read on Paris time in the admin, wherever the editor's computer is; stored in UTC. */
export const parisDate = (name: string, label: string, { required = true } = {}): DateField => ({
  name,
  label,
  type: "date",
  required,
  timezone: {
    defaultTimezone: SESSION_TIME_ZONE,
    supportedTimezones: [{ label: "Heure de Paris", value: SESSION_TIME_ZONE }],
  },
  admin: { date: { pickerAppearance: "dayAndTime", timeIntervals: 15 } },
});

const isEmpty = (value: unknown): boolean => value === null || value === undefined || value === "";

export const wholeNumber =
  (min: number, max: number, { required = true } = {}) =>
  (value: unknown): true | string =>
    (isEmpty(value) && !required) ||
    (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) ||
    `Un nombre entier de ${min.toLocaleString("fr-FR")} à ${max.toLocaleString("fr-FR")}.`;

/** A reduction in whole percent (Task 7.2). The database accepts none: `required` is checked here, where the field shows. */
export const percentField = (
  name: string,
  label: string,
  { required = true } = {},
): NumberField => ({
  name,
  label,
  type: "number",
  validate: wholeNumber(1, MAX_REDUCTION_PERCENT, { required }),
  admin: { step: 1 },
});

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

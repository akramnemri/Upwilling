import { z } from "zod";

import {
  FORMATS,
  LEVELS,
  THEMES,
  type Choice,
  type Format,
  type Level,
  type Theme,
} from "./definitions";

/**
 * The catalogue's address (AC-01): `/formations?theme=…&niveau=…&format=…&page=…`. Every value comes from the
 * visitor, so it is checked against the known choices; an unknown one is ignored, never passed to a query.
 */
export const CATALOG_PATH = "/formations";
export const TRAINERS_PATH = "/formateurs";

export type CatalogFilters = {
  readonly theme: Theme | null;
  readonly level: Level | null;
  readonly format: Format | null;
};

export type CatalogQuery = {
  readonly filters: CatalogFilters;
  readonly page: number;
  /** True when a value of the address was not understood: the page says so. */
  readonly hasIgnoredValues: boolean;
};

export const NO_FILTERS: CatalogFilters = { theme: null, level: null, format: null };

export type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

// No leading zero, sign or decimal, so a page has one address; four digits are more than the catalogue needs.
const pageSchema = z
  .string()
  .regex(/^[1-9]\d{0,3}$/)
  .transform(Number);

export function parseCatalogQuery(params: SearchParams): CatalogQuery {
  const theme = readChoice(params.theme, THEMES);
  const level = readChoice(params.niveau, LEVELS);
  const format = readChoice(params.format, FORMATS);
  const page = isAbsent(params.page) ? null : pageSchema.safeParse(params.page);
  return {
    filters: { theme: theme.value, level: level.value, format: format.value },
    page: page?.data ?? 1,
    hasIgnoredValues:
      theme.ignored || level.ignored || format.ignored || (page !== null && !page.success),
  };
}

export function hasFilters(filters: CatalogFilters): boolean {
  return filters.theme !== null || filters.level !== null || filters.format !== null;
}

/** The one address of a catalogue page: known filters only, and no `page` for the first one. */
export function catalogHref(filters: CatalogFilters, page = 1): string {
  const params = new URLSearchParams();
  addChoice(params, "theme", THEMES, filters.theme);
  addChoice(params, "niveau", LEVELS, filters.level);
  addChoice(params, "format", FORMATS, filters.format);
  if (page > 1) {
    params.set("page", String(page));
  }
  const query = params.toString();
  return query === "" ? CATALOG_PATH : `${CATALOG_PATH}?${query}`;
}

// The filter form sends `theme=` for « Tous les thèmes »: an empty value is no filter, not a mistake.
function isAbsent(value: string | string[] | undefined): boolean {
  return value === undefined || value === "";
}

function readChoice<Value extends string>(
  raw: string | string[] | undefined,
  choices: readonly Choice<Value>[],
): { value: Value | null; ignored: boolean } {
  if (isAbsent(raw)) {
    return { value: null, ignored: false };
  }
  // A repeated parameter arrives as an array: no choice equals it, so it is ignored as well.
  const choice = choices.find(({ urlValue }) => urlValue === raw);
  return choice === undefined
    ? { value: null, ignored: true }
    : { value: choice.value, ignored: false };
}

function addChoice<Value extends string>(
  params: URLSearchParams,
  name: string,
  choices: readonly Choice<Value>[],
  value: Value | null,
): void {
  const choice = choices.find((candidate) => candidate.value === value);
  if (choice !== undefined) {
    params.set(name, choice.urlValue);
  }
}

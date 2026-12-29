import { withFirstOfMonth } from "../../lib/french-date";

/**
 * News addresses and dates (Task 5.3, CB-05), as pure functions shared by the collection and the pages. The same
 * news serve the academy's blog (Task 6.4).
 */
export const NEWS_PATH = "/actualites";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Below the 120 characters a cache tag accepts (core `parseCacheTag`): a longer slug could not be refreshed. */
export const NEWS_SLUG_MAX_LENGTH = 100;

export function isNewsSlug(value: unknown): value is string {
  return (
    typeof value === "string" && value.length <= NEWS_SLUG_MAX_LENGTH && SLUG_PATTERN.test(value)
  );
}

/**
 * The page number of `/actualites?page=…`, or null when it is not one. No leading zero, sign or decimal, so a page
 * has one address.
 */
export function parseNewsPage(value: string | string[] | undefined): number | null {
  if (value === undefined) {
    return 1;
  }
  return typeof value === "string" && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : null;
}

/** The one address of a page of the list: no `page` for the first one. */
export function newsHref(page: number): string {
  return page > 1 ? `${NEWS_PATH}?page=${page}` : NEWS_PATH;
}

// The server runs in UTC; a date chosen in the admin is a day in France.
const TIME_ZONE = "Europe/Paris";
const readable = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: TIME_ZONE });
// Swedish dates read YYYY-MM-DD, the format of `<time>`.
const machineReadable = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE });

/** « 12 mars 2027 », and the same day for `<time>`. */
export function formatNewsDate(isoDate: string): { date: string; dateTime: string } {
  const date = new Date(isoDate);
  return { date: withFirstOfMonth(readable.format(date)), dateTime: machineReadable.format(date) };
}

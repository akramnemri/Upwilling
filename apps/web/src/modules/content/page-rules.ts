import { PREVIEW_PATH_PREFIX } from "../core";

/**
 * Rules on page addresses and links (Task 5.1), as pure functions: used by the `pages` collection when an editor
 * publishes, and by the site when it serves a page.
 */

/** URL part of a page: lowercase letters, digits and single hyphens (`a-propos`, `mentions-legales`). */
export const PAGE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Well under the 120 characters a cache tag key may have (core `parseCacheTag`). */
export const PAGE_SLUG_MAX_LENGTH = 80;

/**
 * The page with this address is the site's home page, shown at `/`. An address rather than a "home page" checkbox:
 * the database already guarantees that a site has only one page per address.
 */
export const HOME_PAGE_SLUG = "accueil";

// Never pages, whatever follows in the address.
const APPLICATION_FOLDERS: ReadonlySet<string> = new Set([
  "_next",
  "admin",
  "api",
  "apercu",
  "brands",
  "compte",
  "dev",
]);

/**
 * Addresses taken by the application itself, on both sites: a route folder wins over a page on every host, so a page
 * there could be published but never displayed. Every folder directly under `src/app` and `public/` must be listed
 * (page-rules.test.ts checks it).
 */
const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  ...APPLICATION_FOLDERS,
  // News list (Task 5.3), forms (Tasks 5.4, 6.3), official documents (Task 5.7), training catalogue (Task 6.1).
  "actualites",
  // Membership (Task 5.5).
  "adhesion",
  "benevolat",
  "contact",
  "documents",
  // Donations (Task 5.6).
  "don",
  "formateurs",
  "formation-entreprise",
  "formations",
  // Receives the page views (Task 5.8b).
  "mesure",
]);

export const isReservedSlug = (slug: string): boolean => RESERVED_SLUGS.has(slug);

/** Folders where every address belongs to the application, not only the folder's own (redirect-rules.ts). */
export const isApplicationFolder = (name: string): boolean => APPLICATION_FOLDERS.has(name);

/**
 * Why `slug` cannot be a page's address, in French for the editor, or null when it can. Short: the admin shows it in
 * a one-line bubble. Two pages of one site with the same address: collections/page-address.ts.
 */
export function pageSlugProblem(slug: unknown): string | null {
  if (typeof slug !== "string" || !PAGE_SLUG_PATTERN.test(slug)) {
    return "Minuscules, chiffres et tirets seulement.";
  }
  if (slug.length > PAGE_SLUG_MAX_LENGTH) {
    return `${PAGE_SLUG_MAX_LENGTH} caractères au maximum.`;
  }
  return RESERVED_SLUGS.has(slug) ? "Adresse réservée : choisissez-en une autre." : null;
}

// Everything else (`javascript:`, `data:`, `//other-site`, `/\other-site`, spaces) is refused.
const SAFE_HREF_PATTERN =
  /^(?:https?:\/\/[^\s\\/][^\s\\]*|\/(?![/\\])[^\s\\]*|#[^\s\\]+|mailto:[^\s\\]+|tel:\+?[\d.-]+)$/i;

/** Links editors may write: a page of the site, a section of the page, another site, an email or a phone number. */
export function isSafeHref(value: unknown): value is string {
  return typeof value === "string" && SAFE_HREF_PATTERN.test(value);
}

/** The preview of a saved page, on the admin host only (core `resolveRoute`); null before the first save. */
export function pagePreviewPath(pageId: unknown): string | null {
  return typeof pageId === "number" || typeof pageId === "string"
    ? `${PREVIEW_PATH_PREFIX}/${pageId}`
    : null;
}

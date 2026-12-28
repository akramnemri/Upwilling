/**
 * Rules of the page counters (ADR-028, Task 5.8b), as pure functions shared by the browser and the server. Whatever a
 * browser sends is a claim by a stranger: the server checks it again with these.
 *
 * Kept free of Payload and Next.js imports.
 */

/** Where the browser sends a page view. */
export const PAGE_VIEW_PATH = "/mesure";

/** What the browser sends: the address without its query, and the site the visitor came from, if any. */
export type PageView = { path: string; referrer?: string };

/** Enough for the longest page address and domain; anything bigger is not a page view. */
export const MAX_PAGE_VIEW_BYTES = 1024;

const MAX_PATH_LENGTH = 300;

/** Personal or technical pages: never sent, and never counted if sent anyway. */
const NEVER_COUNTED = ["/compte", "/dev", "/admin", "/api", "/apercu"];

export const isCountedArea = (path: string): boolean =>
  !NEVER_COUNTED.some((folder) => path === folder || path.startsWith(`${folder}/`));

/**
 * The address without query or hash, where tokens and email addresses travel, or null when it is not one. Whether the
 * page exists is checked apart.
 */
export function cleanPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/")) {
    return null;
  }
  const path = value.split(/[?#]/, 1)[0] ?? "";
  return path.length <= MAX_PATH_LENGTH && isCountedArea(path) ? path : null;
}

/** The name a page is counted under: a page about one person is counted without saying whose. */
export const countedPath = (path: string): string =>
  path.replace(/^\/formateurs\/[^/]+$/, "/formateurs/[slug]");

const MAX_DOMAIN_LENGTH = 100;
const DOMAIN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])$/;
/** Names that only exist inside a network or in documentation. */
const NOT_PUBLIC =
  /\.(?:localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|example)$/;

/**
 * The site a visitor came from, in lowercase, or null: only a public host name is kept, never an IP address, a port,
 * credentials, a path or this site itself.
 */
export function referrerDomain(value: unknown, ownHostname: string): string | null {
  if (typeof value !== "string" || value.length > MAX_DOMAIN_LENGTH) {
    return null;
  }
  const domain = value.toLowerCase();
  return DOMAIN.test(domain) && !NOT_PUBLIC.test(domain) && domain !== ownHostname ? domain : null;
}

const BOTS =
  /(?<!cu)bot|crawl|spider|slurp|scrap|headless|lighthouse|preview|monitor|uptime|curl|wget|python|java\/|okhttp|axios|node|go-http|facebookexternalhit/i;

/** Robots that say so (« Cubot » is a phone), and callers that say nothing. The value is read here and goes no further. */
export const isObviousBot = (userAgent: string | null): boolean =>
  userAgent === null || userAgent.trim() === "" || BOTS.test(userAgent);

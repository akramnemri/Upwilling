import { isApplicationFolder, isReservedSlug, isSafeHref } from "./page-rules";

/** Rules on redirects (Task 5.2), as pure functions: used by the `redirects` collection and by the sites. */

const MAX_PATH_LENGTH = 500;

/**
 * One form per address, for a stored redirect and for a request alike: decoded, lowercase, without a trailing
 * slash. Null for anything that is not a plain path of the site.
 */
export function normalizeRedirectPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.length > MAX_PATH_LENGTH) {
    return null;
  }
  let path: string;
  try {
    path = decodeURIComponent(value);
  } catch {
    return null;
  }
  path = path.normalize("NFC").toLowerCase();
  if (path.length > 1) {
    path = path.replace(/\/+$/, "");
  }
  return path === "" || path.includes("//") || /[\s\\?#]/.test(path) ? null : path;
}

/** Why `value` cannot be an old address, in French for the editor, or null when it can. */
export function redirectSourceProblem(value: unknown): string | null {
  const path = normalizeRedirectPath(value);
  if (path === null) {
    return "Commencez par « / », sans espace, « ? » ni « # ».";
  }
  const [first = "", ...rest] = path.slice(1).split("/");
  if (first === "" || isApplicationFolder(first) || (rest.length === 0 && isReservedSlug(first))) {
    return "Adresse utilisée par le site lui-même.";
  }
  return null;
}

/** Why visitors cannot be sent to `value`, or null when they can: a page of the site or another site. */
export function redirectTargetProblem(value: unknown): string | null {
  return isSafeHref(value) && /^(?:\/|https?:)/i.test(value)
    ? null
    : "Une page du site (« /a-propos ») ou une adresse « https://… ».";
}

/** The path a destination leads to on this site, comparable with `normalizeRedirectPath`; null for another site. */
export const redirectTargetPath = (target: string): string | null =>
  normalizeRedirectPath(target.split(/[?#]/)[0]);

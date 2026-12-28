/** Address of a training or a trainer: lowercase letters, digits and single hyphens, as for pages. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Below the 120 characters a cache tag accepts (core `parseCacheTag`): a longer slug could not be refreshed. */
export const MAX_SLUG_LENGTH = 100;

export function isSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}

import type { Access, PayloadRequest } from "payload";

/**
 * Any logged-in admin user. Until Task 3.3 adds roles, every account is an administrator account
 * (created by the seed or by an existing administrator), so this is the strictest rule we can express.
 * Task 3.3 replaces its uses with role- and tenant-aware helpers.
 */
export const isAuthenticated: Access = ({ req }) => req.user !== null && req.user !== undefined;

/** Admin panel access: same rule as `isAuthenticated`, typed for `access.admin`. */
export function canAccessAdmin({ req }: { req: PayloadRequest }): boolean {
  return req.user !== null && req.user !== undefined;
}

/**
 * Editorial collections with drafts: visitors (no user) read published documents only; logged-in users read
 * everything their tenants allow (the multi-tenant plugin narrows this to their tenants, Task 3.2).
 */
export const isPublishedOrAuthenticated: Access = ({ req }) =>
  req.user !== null && req.user !== undefined ? true : { _status: { equals: "published" } };

/** Nobody, from any request; only migrations and system code (Local API without a user) may do it. */
export const nobody: Access = () => false;

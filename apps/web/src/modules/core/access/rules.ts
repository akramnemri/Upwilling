import type { Access, FieldAccess, PayloadRequest, Where } from "payload";

import {
  canUseAdmin,
  isContentStaff,
  isSuperAdmin,
  siteIdsWithRole,
  type AccessUser,
  type SiteRole,
} from "./roles";

/**
 * Access functions for collections (01_ARCHITECTURE.md §8, Task 3.3). Deny by default: each returns `false`
 * unless a role grants the action. On tenant-scoped collections the multi-tenant plugin adds its own condition
 * on top (the document's site must be one of the user's sites), except for super admins, who see every site.
 */

const userOf = (req: PayloadRequest): AccessUser | null => req.user ?? null;

/** Nobody, from any request; only migrations and system code (Local API without a user) may do it. */
export const nobody: Access = () => false;

/** Everyone, visitors included: for public values only. */
export const anyone: Access = () => true;

export const superAdminOnly: Access = ({ req }) => isSuperAdmin(userOf(req));

/** Super admins and staff working on at least one site (the plugin then keeps staff to their sites). */
export const contentStaff: Access = ({ req }) => isContentStaff(userOf(req));

/** Admin panel access (`access.admin` of the users collection): super admins, staff and trainers. */
export function canAccessAdmin({ req }: { req: PayloadRequest }): boolean {
  return canUseAdmin(userOf(req));
}

/**
 * Documents of the sites where the user holds at least `minimum` (read, update, delete). Super admins: all.
 * Not for `create`, where Payload has no document to filter: use `contentStaff` or `superAdminOnly`.
 */
export function siteRole(minimum: SiteRole): Access {
  return ({ req }) => {
    const user = userOf(req);
    if (isSuperAdmin(user)) {
      return true;
    }
    const ids = siteIdsWithRole(user, minimum);
    return ids.length === 0 ? false : ({ tenant: { in: ids } } satisfies Where);
  };
}

export const PUBLISHED: Where = { _status: { equals: "published" } };

/** Editorial collections with drafts: content staff read everything (of their sites), others published only. */
export const publishedOrContentStaff: Access = ({ req }) =>
  isContentStaff(userOf(req)) ? true : PUBLISHED;

/** Own account only (read, update); super admins reach every account. */
export const selfOrSuperAdmin: Access = ({ req }) => {
  const user = userOf(req);
  if (user === null) {
    return false;
  }
  return isSuperAdmin(user) ? true : ({ id: { equals: user.id } } satisfies Where);
};

/** Field-level: only a super admin may set or change the field (roles, site assignments). */
export const superAdminField: FieldAccess = ({ req }) => isSuperAdmin(userOf(req));

/** The multi-tenant plugin's `userHasAccessToAllTenants`: super admins work on every site. */
export const hasAccessToAllSites = (user: unknown): boolean => isSuperAdmin(user as AccessUser);

/**
 * For the multi-tenant plugin's `accessResultOverride`. The plugin keeps every logged-in user to their own sites,
 * and a user with no site (a trainer, a public account) gets nothing at all. On collections that visitors may
 * read, such users should read exactly what a visitor reads, and do nothing else: this gives them `visitorRead`
 * for reads and refuses every other action. Content staff keep the plugin's result.
 */
export function visitorAccessForNonStaff(visitorRead: true | Where) {
  return ({
    accessKey,
    accessResult,
    req,
  }: {
    accessKey: string;
    accessResult: boolean | Where;
    req: PayloadRequest;
  }): boolean | Where => {
    if (req.user === null || req.user === undefined || isContentStaff(userOf(req))) {
      return accessResult;
    }
    return accessKey === "read" ? visitorRead : false;
  };
}

/**
 * `accessResultOverride` for public uploads (Task 5.1). Media records belong to one site, like pages; the files
 * themselves are on public pages, so anyone may download them. Without this exception, staff logged in for one site
 * (one session for both sites, ADR-006) would see the other site's pages without their images.
 */
export function publicFilesOfEverySite(args: {
  accessKey: string;
  accessResult: boolean | Where;
  isReadingStaticFile?: boolean;
  req: PayloadRequest;
}): boolean | Where {
  return args.accessKey === "read" && args.isReadingStaticFile === true
    ? true
    : visitorAccessForNonStaff(true)(args);
}

/**
 * `admin.hidden` for content collections: only content staff see them in the admin panel. Trainers have nothing
 * to manage yet (the LMS comes later), so the admin shows them their own account only, although they may read
 * published content through the API like any visitor (roadmap Task 3.3).
 */
export const hiddenFromNonStaff = ({ user }: { user: unknown }): boolean =>
  !isContentStaff(user as AccessUser | null);

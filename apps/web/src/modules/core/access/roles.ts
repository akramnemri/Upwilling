/**
 * Roles (01_ARCHITECTURE.md §8, ADR-006, Task 3.3). Pure functions over the logged-in user, so every rule can be
 * unit-tested without a database. Collections use the access functions in `rules.ts`, built on these.
 *
 * - `roles` (account-wide): `superAdmin` (everything, every site), `staff` (works on the sites listed in
 *   `tenants`), `trainer` (academy trainers; admin login, drafts of their own courses: `lms`). No role = a
 *   public account (learner, member, donor), which never enters the admin.
 * - `tenants[].role` (per site, staff only): `editor` (the site's pages) or `manager` (also deletes pages and
 *   edits the site's settings). A `manager` can do everything an `editor` can.
 */
export const ROLES = ["superAdmin", "staff", "trainer"] as const;
export type Role = (typeof ROLES)[number];

export const SITE_ROLES = ["editor", "manager"] as const;
export type SiteRole = (typeof SITE_ROLES)[number];

/** The parts of a user the rules read: Payload's `req.user`, or nothing for a visitor. */
export type AccessUser = {
  id: number | string;
  collection?: string;
  roles?: readonly (Role | null)[] | null;
  tenants?:
    | readonly {
        tenant?: number | string | { id: number | string } | null;
        role?: SiteRole | null;
      }[]
    | null;
};

type MaybeUser = AccessUser | null | undefined;

export function hasRole(user: MaybeUser, role: Role): boolean {
  return user?.roles?.includes(role) === true;
}

export function isSuperAdmin(user: MaybeUser): boolean {
  return hasRole(user, "superAdmin");
}

/** Who may open the admin panel: super admins, staff and trainers. Public accounts and visitors never. */
export function canUseAdmin(user: MaybeUser): boolean {
  return ROLES.some((role) => hasRole(user, role));
}

const SITE_ROLE_RANK: Record<SiteRole, number> = { editor: 1, manager: 2 };

/**
 * Ids of the sites where the user works with at least `minimum` (a manager is also an editor). Empty for
 * anyone without the `staff` role: a site row on a trainer or public account grants nothing.
 */
export function siteIdsWithRole(user: MaybeUser, minimum: SiteRole): (number | string)[] {
  if (!hasRole(user, "staff")) {
    return [];
  }
  const ids: (number | string)[] = [];
  for (const row of user?.tenants ?? []) {
    const id = typeof row.tenant === "object" && row.tenant !== null ? row.tenant.id : row.tenant;
    const rank = row.role === null || row.role === undefined ? 0 : SITE_ROLE_RANK[row.role];
    if (id !== null && id !== undefined && rank >= SITE_ROLE_RANK[minimum]) {
      ids.push(id);
    }
  }
  return ids;
}

/** Super admin, or staff working on at least one site: the people who edit content. */
export function isContentStaff(user: MaybeUser): boolean {
  return isSuperAdmin(user) || siteIdsWithRole(user, "editor").length > 0;
}

/** A trainer who is not also part of the team: the admin holds nothing for them but their courses. */
export function onlyPreparesCourses(user: MaybeUser): boolean {
  return hasRole(user, "trainer") && !isContentStaff(user);
}

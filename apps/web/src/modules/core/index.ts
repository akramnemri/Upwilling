// Public interface of the `core` module: other modules import from here only (01_ARCHITECTURE.md §7).
export {
  normalizePathForRules,
  resolveRoute,
  roleFromEnv,
  type AppRole,
  type RouteDecision,
} from "./routing/route-rules";
export { TENANT_SLUGS, type HostTarget, type TenantSlug } from "./tenancy/hosts";
export { normalizeHost, resolveHost } from "./tenancy/resolve-host";
export {
  anyone,
  contentStaff,
  hasAccessToAllSites,
  hiddenFromNonStaff,
  isContentStaff,
  isSuperAdmin,
  nobody,
  PUBLISHED,
  publishedOrContentStaff,
  ROLES,
  SITE_ROLES,
  siteRole,
  superAdminField,
  superAdminOnly,
  visitorAccessForNonStaff,
  type Role,
  type SiteRole,
} from "./access";

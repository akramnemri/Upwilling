// Public interface of the `core` module: other modules import from here only (01_ARCHITECTURE.md §7).
export {
  normalizePathForRules,
  PREVIEW_PATH_PREFIX,
  resolveRoute,
  roleFromEnv,
  type AppRole,
  type RouteDecision,
} from "./routing/route-rules";
export {
  cacheTag,
  parseCacheTag,
  SITE_SETTINGS_KEY,
  WHOLE_COLLECTION,
  type CacheTag,
  type RevalidatedCollection,
} from "./revalidation/tags";
export {
  ALL_FEATURES_ON,
  FEATURE_COPY,
  featuresFromSettings,
  SITE_FEATURES,
  type SiteFeature,
  type SiteFeatures,
} from "./features/definitions";
export { siteUrl } from "./tenancy/site-url";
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
  publicFilesOfEverySite,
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

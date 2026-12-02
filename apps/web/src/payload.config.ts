import path from "node:path";
import { fileURLToPath } from "node:url";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { s3Storage } from "@payloadcms/storage-s3";
import { fr } from "@payloadcms/translations/languages/fr";
import { buildConfig, type Plugin } from "payload";
import sharp from "sharp";

import { multiTenantPlugin } from "@payloadcms/plugin-multi-tenant";

import { getPayloadSettings } from "./lib/payload-settings";
import { Media, Pages } from "./modules/content/payload";
import { SiteSettings, Tenants, Users } from "./modules/core/payload";
import type { Config } from "./payload-types";

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * WORKAROUND for @payloadcms/plugin-multi-tenant 3.93.0 — delete when moving to Payload ≥ 3.94.0 (ADR-018).
 * The plugin registers its GlobalViewRedirect with `tenantsArrayFieldName`/`tenantsArrayTenantFieldName`, but the
 * 3.93.0 component reads `tenantArrayFieldName`/`tenantArrayTenantFieldName`: it then finds no site for anyone and
 * sends every user from the site settings back to the dashboard (found in Task 3.2's manual test). This copies the
 * two props under the names the component reads. Fixed upstream in 3.94.0.
 */
const passMultiTenantRedirectProps: Plugin = (config) => {
  for (const action of config.admin?.components?.actions ?? []) {
    if (
      typeof action === "object" &&
      action.path === "@payloadcms/plugin-multi-tenant/rsc#GlobalViewRedirect" &&
      action.serverProps !== undefined
    ) {
      const props: Record<string, unknown> = { ...action.serverProps };
      props["tenantArrayFieldName"] = props["tenantsArrayFieldName"];
      props["tenantArrayTenantFieldName"] = props["tenantsArrayTenantFieldName"];
      action.serverProps = props;
    }
  }
  return config;
};
const settings = getPayloadSettings();
const mediaUpload = typeof Media.upload === "object" ? Media.upload : {};

/**
 * Payload CMS (Task 3.1). One configuration for the whole application; collections live in their module
 * (02_CODING_STANDARDS.md §3) and are only listed here. The admin is served on the admin host only
 * (core `resolveRoute`).
 */
export default buildConfig({
  secret: settings.secret,
  admin: {
    user: Users.slug,
    importMap: { baseDir: dirname },
    meta: { titleSuffix: " — UpWilling" },
  },
  // Admin interface in French only.
  i18n: {
    fallbackLanguage: "fr",
    supportedLanguages: { fr },
  },
  // ADR-014: French by default, English declared for TR-10 but not used yet. Fields opt in with
  // `localized: true`; a read without a locale gets French.
  localization: {
    locales: [
      { code: "fr", label: "Français" },
      { code: "en", label: "English" },
    ],
    defaultLocale: "fr",
    fallback: true,
  },
  collections: [
    Users,
    Tenants,
    SiteSettings,
    Pages,
    // The upload folder depends on the environment, so it is set here rather than in the module.
    // Not tenant-scoped yet: media join the tenants with the page builder (Task 5.1, supervisor 2026-12-02).
    { ...Media, upload: { ...mediaUpload, staticDir: settings.mediaDir } },
  ],
  editor: lexicalEditor(),
  db: postgresAdapter({
    pool: { connectionString: settings.databaseUrl },
    // Migrations are the only way the schema changes, locally too (01_ARCHITECTURE.md §9): Payload's dev
    // "push" is off, so a local database never drifts from what CI and the servers run, and `migrate`
    // never stops on Payload's "database was changed in dev mode" prompt. After a schema change:
    // `pnpm migrate:create <name>` then `pnpm migrate`.
    push: false,
    migrationDir: path.resolve(dirname, "migrations"),
  }),
  upload: {
    limits: { fileSize: 10 * 1024 * 1024 },
  },
  sharp,
  plugins: [
    // Tenancy (01_ARCHITECTURE.md §6, ADR-002, Task 3.2): adds the `tenant` field to the listed collections and the
    // `tenants` list to users, filters the admin by the selected site, and refuses writes into a site the user
    // is not assigned to. Visitors' reads are filtered by the requesting host in the content services.
    multiTenantPlugin<Config>({
      tenantsSlug: Tenants.slug,
      collections: {
        [Pages.slug]: {},
        // One settings document per site.
        [SiteSettings.slug]: { isGlobal: true },
      },
      // Deleting a site never deletes its content (tenants cannot be deleted anyway).
      cleanupAfterTenantDelete: false,
      // No one sees every site by role until Task 3.3 adds roles: access comes from the user's assigned sites.
      userHasAccessToAllTenants: () => false,
      i18n: {
        translations: {
          fr: {
            "nav-tenantSelector-label": "Site",
            "assign-tenant-button-label": "Changer de site",
            "assign-tenant-modal-title": "Changer « {{title}} » de site",
            "field-assignedTenant-label": "Site",
          },
        },
      },
    }),
    passMultiTenantRedirectProps,
    // ADR-008: media on R2's public bucket once the Cloudflare account exists; MEDIA_DIR until then.
    s3Storage({
      enabled: settings.r2 !== undefined,
      // Same database schema with and without R2, so one set of migrations fits every environment.
      alwaysInsertFields: true,
      collections: { [Media.slug]: true },
      bucket: settings.r2?.publicBucket ?? "",
      config: {
        endpoint: settings.r2?.endpoint ?? "",
        region: "auto",
        credentials: {
          accessKeyId: settings.r2?.accessKeyId ?? "",
          secretAccessKey: settings.r2?.secretAccessKey ?? "",
        },
      },
    }),
  ],
  typescript: {
    outputFile: path.resolve(dirname, "payload-types.ts"),
  },
  // REST and the Local API are enough; GraphQL would only add an endpoint and a schema to expose.
  graphQL: { disable: true },
  telemetry: false,
});

import path from "node:path";
import { fileURLToPath } from "node:url";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { nodemailerAdapter } from "@payloadcms/email-nodemailer";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { s3Storage } from "@payloadcms/storage-s3";
import { fr } from "@payloadcms/translations/languages/fr";
import { buildConfig, type CollectionConfig } from "payload";
import sharp from "sharp";

import { multiTenantPlugin } from "@payloadcms/plugin-multi-tenant";

import { frenchDateFields } from "./lib/french-date-fields";
import { getPayloadSettings } from "./lib/payload-settings";
import { AnalyticsEvents, audienceReportAdmin } from "./modules/analytics/payload";
import {
  applyOrderToCompanySeats,
  companyInvoiceEmailTask,
  companyInvoiceTask,
  companyOrderNoticeTask,
  CompanyOrders,
  companyTransferEndpoints,
  ownCompanyOrdersOnAnySite,
  ownReservationsOnAnySite,
  PromoCodes,
  PublicSessions,
  purchaseFunnelAdmin,
  ReducedRates,
  seatNotificationTask,
  SeatReservations,
  TrainerProfiles,
  Trainings,
  VISIBLE_SESSIONS,
} from "./modules/catalog/payload";
import {
  CommerceSettings,
  Invoices,
  Orders,
  ownInvoicesOnAnySite,
  processStripeEventTask,
  StripeEvents,
} from "./modules/commerce/payload";
import {
  Media,
  NavigationMenus,
  News,
  Pages,
  Redirects,
  safeLinkFeature,
  withPublicAddress,
} from "./modules/content/payload";
import {
  hasAccessToAllSites,
  isSuperAdmin,
  onlyPreparesCourses,
  publicFilesOfEverySite,
  PUBLISHED,
  SITE_ROLES,
  superAdminField,
  visitorAccessForNonStaff,
} from "./modules/core";
import {
  jobsCollectionOverrides,
  restrictEditingLocks,
  revalidateTask,
  SiteSettings,
  Tenants,
  Users,
} from "./modules/core/payload";
import { requireSite } from "./modules/core/tenancy/missing-site";
import { frenchSiteListLabels } from "./modules/core/tenancy/site-list-labels";
import { OfficialDocuments, PUBLIC_DOCUMENTS } from "./modules/documents/payload";
import { FormSubmissions } from "./modules/forms/payload";
import {
  CourseFiles,
  courseInvitationTask,
  courseReviewEmailTask,
  CourseReviews,
  Courses,
  Enrollments,
  followedCourseFiles,
  followedCourseParts,
  followedCourses,
  inviteParticipants,
  learningReportAdmin,
  Lessons,
  Modules,
  orFollowed,
  withdrawWithOrder,
} from "./modules/lms/payload";
import {
  ACTIVE_PLANS,
  applyOrderToDonation,
  applyOrderToMembership,
  Donations,
  issueReceiptTask,
  MembershipPlans,
  Memberships,
  ownMembershipsOnAnySite,
  ownReceiptsOnAnySite,
  receiptEmailTask,
  Receipts,
  refundNoticeTask,
} from "./modules/membership/payload";
import { sendEmailTask } from "./modules/notifications/payload";
import type { Config } from "./payload-types";

const dirname = path.dirname(fileURLToPath(import.meta.url));

const settings = getPayloadSettings();
const mediaUpload = typeof Media.upload === "object" ? Media.upload : {};
const documentsUpload =
  typeof OfficialDocuments.upload === "object" ? OfficialDocuments.upload : {};
const courseFilesUpload = typeof CourseFiles.upload === "object" ? CourseFiles.upload : {};

/**
 * Payload CMS (Task 3.1). One configuration for the whole application; collections live in their module
 * (02_CODING_STANDARDS.md §3) and are only listed here. The admin is served on the admin host only
 * (core `resolveRoute`).
 */
/** The collection's own auth options (users.ts always defines them as an object). */
function authOptions(
  collection: CollectionConfig,
): Exclude<CollectionConfig["auth"], boolean | undefined> {
  if (typeof collection.auth !== "object") {
    throw new Error(`${collection.slug} must define its auth options as an object`);
  }
  return collection.auth;
}

// A company's seats once paid, by card or by transfer, then the online courses of the training (Task 8.2).
const applyToCompanySeats = applyOrderToCompanySeats([inviteParticipants]);

const config = buildConfig({
  secret: settings.secret,
  // ADR-006, Task 3.4d: a cookie-authenticated request counts only from our own addresses (or, without an Origin
  // header, a same-site browser navigation). Server actions check Origin against Host as well.
  csrf: settings.csrfOrigins,
  admin: {
    user: Users.slug,
    importMap: { baseDir: dirname },
    meta: { titleSuffix: " — UpWilling" },
    // Payload's default asks gravatar.com for a picture, sending a hash of the user's email to a third party.
    avatar: "default",
    // Payload's default is in American order, with AM and PM. Lists and titles only: see `frenchDateFields`.
    dateFormat: "d MMMM yyyy, HH:mm",
    components: {
      afterNavLinks: [
        ...audienceReportAdmin.afterNavLinks,
        ...purchaseFunnelAdmin.afterNavLinks,
        ...learningReportAdmin.afterNavLinks,
      ],
      views: {
        ...audienceReportAdmin.views,
        ...purchaseFunnelAdmin.views,
        ...learningReportAdmin.views,
      },
      beforeDashboard: ["/modules/lms/components/CoursesAtWork#CoursesAtWork"],
    },
  },
  // Admin interface in French only.
  i18n: {
    fallbackLanguage: "fr",
    supportedLanguages: { fr },
    // Payload says « Projet actuel » for the current draft in the version history.
    translations: { fr: { version: { currentDraft: "Brouillon actuel" } } },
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
    // Courses are published from the French text: a trainer has no other language to choose in the admin.
    filterAvailableLocales: ({ locales, req }) =>
      onlyPreparesCourses(req.user) ? locales.filter(({ code }) => code === "fr") : locales,
  },
  collections: [
    // The session cookie's domain and Secure flag depend on the environment (ADR-006, Task 3.4b).
    {
      ...Users,
      auth: {
        ...authOptions(Users),
        cookies: {
          sameSite: "Lax",
          secure: settings.authCookies.secure,
          // Unset: host-only (local).
          ...(settings.authCookies.domain === undefined
            ? {}
            : { domain: settings.authCookies.domain }),
        },
      },
    },
    Tenants,
    SiteSettings,
    Pages,
    Trainings,
    TrainerProfiles,
    // The upload folder depends on the environment, so it is set here rather than in the module.
    // The media collection only may get a public address: the other files below are private (ADR-008).
    withPublicAddress(
      { ...Media, upload: { ...mediaUpload, staticDir: settings.mediaDir } },
      settings.mediaPublicUrl,
    ),
    FormSubmissions,
    PublicSessions,
    SeatReservations,
    // The catalogue does not know the online courses: what an undone order gave is taken back here (Task 8.2).
    {
      ...CompanyOrders,
      endpoints: companyTransferEndpoints([applyToCompanySeats]),
      hooks: {
        ...CompanyOrders.hooks,
        afterChange: [...(CompanyOrders.hooks?.afterChange ?? []), withdrawWithOrder],
      },
    },
    PromoCodes,
    ReducedRates,
    NavigationMenus,
    Redirects,
    News,
    Orders,
    StripeEvents,
    Invoices,
    CommerceSettings,
    MembershipPlans,
    Memberships,
    Donations,
    Receipts,
    AnalyticsEvents,
    // Private unless published: a folder of their own, never the public media one (ADR-029).
    { ...OfficialDocuments, upload: { ...documentsUpload, staticDir: settings.documentsDir } },
    Courses,
    Modules,
    Lessons,
    // Private too, and apart from the association's documents (ADR-033).
    { ...CourseFiles, upload: { ...courseFilesUpload, staticDir: settings.courseFilesDir } },
    Enrollments,
    CourseReviews,
  ],
  // Payload's usual tools, with the links checked as everywhere else (introduction text of the pages).
  editor: lexicalEditor({
    features: ({ defaultFeatures }) => [
      ...defaultFeatures.filter(({ key }) => key !== "link"),
      safeLinkFeature(),
    ],
  }),
  // ADR-012 (Task 3.4a): SMTP only where SMTP_HOST is set, which is the worker (Mailpit locally and on recette,
  // Brevo's relay in production). Elsewhere Payload has no adapter and prints any email to the log; account
  // emails never go that way: they are queued and sent by the worker.
  ...(settings.email === undefined
    ? {}
    : {
        email: nodemailerAdapter({
          defaultFromAddress: settings.email.fromAddress,
          defaultFromName: settings.email.fromName,
          // Payload starts without waiting for the mail server; a failed send is retried by its job.
          skipVerify: true,
          transportOptions: {
            host: settings.email.host,
            port: settings.email.port,
            secure: settings.email.secure,
            // A dependency call has a timeout (01_ARCHITECTURE.md §10): a stuck mail server fails the attempt,
            // which the job retries, instead of holding the worker past its heartbeat.
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 20_000,
            ...(settings.email.auth === undefined ? {} : { auth: settings.email.auth }),
          },
        }),
      }),
  // Background jobs (ADR-007, Task 3.4a): stored in the database, run by the worker container only. Requests
  // may neither run nor queue jobs through the REST API (the app queues through the Local API); only a super
  // admin may cancel one. The jobs collection itself is closed to every request (Payload's default).
  jobs: {
    tasks: [
      sendEmailTask,
      revalidateTask,
      seatNotificationTask,
      // What each kind of order gives once paid: commerce does not know what it sells.
      processStripeEventTask([applyOrderToMembership, applyOrderToDonation, applyToCompanySeats]),
      companyOrderNoticeTask,
      companyInvoiceTask,
      companyInvoiceEmailTask,
      courseInvitationTask,
      courseReviewEmailTask,
      issueReceiptTask,
      receiptEmailTask,
      refundNoticeTask,
    ],
    // Read-only list for super admins, without the jobs' input (Task 3.5a).
    jobsCollectionOverrides,
    access: {
      run: () => false,
      queue: () => false,
      cancel: ({ req }) => isSuperAdmin(req.user),
    },
  },
  db: postgresAdapter({
    pool: { connectionString: settings.databaseUrl },
    // Migrations are the only way the schema changes, locally too (01_ARCHITECTURE.md §9): Payload's dev
    // "push" is off, so a local database never drifts from what CI and the servers run, and `migrate`
    // never stops on Payload's "database was changed in dev mode" prompt. After a schema change:
    // `pnpm migrate:create <name>` then `pnpm migrate`.
    push: false,
    // The blocks of a page are one JSON column instead of about 60 tables (ADR-009 update, Task 5.1): adding or
    // changing a block needs no migration. Applies to every `blocks` field of the application.
    blocksAsJSON: true,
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
        // Trainers and public accounts have no site: they read what a visitor reads, nothing more (Task 3.3).
        [Pages.slug]: { accessResultOverride: visitorAccessForNonStaff(PUBLISHED) },
        // Files belong to one site; anyone may download them (Task 5.1).
        [Media.slug]: { accessResultOverride: publicFilesOfEverySite },
        // Academy only (Task 6.1): the collections' own access refuses the association's staff.
        [Trainings.slug]: { accessResultOverride: visitorAccessForNonStaff(PUBLISHED) },
        [TrainerProfiles.slug]: { accessResultOverride: visitorAccessForNonStaff(PUBLISHED) },
        [PublicSessions.slug]: { accessResultOverride: visitorAccessForNonStaff(VISIBLE_SESSIONS) },
        [SeatReservations.slug]: { accessResultOverride: ownReservationsOnAnySite },
        [CompanyOrders.slug]: { accessResultOverride: ownCompanyOrdersOnAnySite },
        // Prices (Task 7.2): for the academy's managers, by the collections' own access.
        [PromoCodes.slug]: {},
        [ReducedRates.slug]: { isGlobal: true },
        // Old addresses of each site, and one header and footer per site (Task 5.2).
        [Redirects.slug]: { accessResultOverride: visitorAccessForNonStaff(true) },
        [NavigationMenus.slug]: {
          isGlobal: true,
          accessResultOverride: visitorAccessForNonStaff(true),
        },
        // One settings document per site.
        [SiteSettings.slug]: {
          isGlobal: true,
          accessResultOverride: visitorAccessForNonStaff(true),
        },
        // Personal data (Task 5.4): a message never moves to the other site, a separate data controller.
        [FormSubmissions.slug]: { tenantFieldOverrides: { access: { update: () => false } } },
        // Staff of one site never see the other's drafts, highlighted or not (Task 5.3).
        [News.slug]: { accessResultOverride: visitorAccessForNonStaff(PUBLISHED) },
        // Payments (ADR-011): each site is its own legal entity.
        [Orders.slug]: {},
        [StripeEvents.slug]: {},
        [Invoices.slug]: { accessResultOverride: ownInvoicesOnAnySite },
        [CommerceSettings.slug]: { isGlobal: true },
        // Association only (Task 5.5): the collections' own access refuses the academy's staff.
        [MembershipPlans.slug]: { accessResultOverride: visitorAccessForNonStaff(ACTIVE_PLANS) },
        [Memberships.slug]: { accessResultOverride: ownMembershipsOnAnySite },
        [Donations.slug]: {},
        [Receipts.slug]: { accessResultOverride: ownReceiptsOnAnySite },
        // Counted events (Task 5.8a): its own access keeps managers to their site; nobody writes.
        [AnalyticsEvents.slug]: {},
        // Association only (Task 5.7): the collection's own access refuses everybody but its managers.
        [OfficialDocuments.slug]: {
          accessResultOverride: visitorAccessForNonStaff(PUBLIC_DOCUMENTS),
        },
        // Academy only (Task 8.1), nothing public: managers, and trainers for their own courses. A trainer's account
        // lists the academy as its site. Learners have no site: what they follow is added here (Task 8.2).
        [Courses.slug]: { accessResultOverride: orFollowed(followedCourses) },
        [Modules.slug]: { accessResultOverride: orFollowed(followedCourseParts) },
        [Lessons.slug]: { accessResultOverride: orFollowed(followedCourseParts) },
        [CourseFiles.slug]: { accessResultOverride: orFollowed(followedCourseFiles) },
        [Enrollments.slug]: {},
        [CourseReviews.slug]: {},
      },
      // Deleting a site never deletes its content (tenants cannot be deleted anyway).
      cleanupAfterTenantDelete: false,
      // Super admins work on every site; everyone else only on the sites listed on their account (Task 3.3).
      userHasAccessToAllTenants: hasAccessToAllSites,
      // The sites of an account, with the level on each. Only a super admin changes them (no self-assignment).
      tenantsArrayField: {
        arrayFieldAccess: { create: superAdminField, update: superAdminField },
        rowFields: [
          {
            name: "role",
            label: "Niveau sur ce site",
            type: "select",
            required: true,
            defaultValue: "editor",
            options: SITE_ROLES.map((value) => ({
              value,
              label:
                value === "editor"
                  ? "Rédacteur (pages)"
                  : "Responsable (pages, suppression, réglages)",
            })),
          },
        ],
      },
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
    // After the multi-tenant plugin: no content without a site, whatever the admin or the API sent.
    requireSite,
    // After the multi-tenant plugin: French labels for the site list it adds to accounts.
    frenchSiteListLabels(Users.slug),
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
    frenchDateFields,
  ],
  typescript: {
    outputFile: path.resolve(dirname, "payload-types.ts"),
  },
  // REST and the Local API are enough; GraphQL would only add an endpoint and a schema to expose.
  graphQL: { disable: true },
  telemetry: false,
});

export default config.then(restrictEditingLocks);

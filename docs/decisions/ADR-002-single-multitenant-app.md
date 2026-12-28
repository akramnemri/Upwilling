# ADR-002 — One Next.js + Payload 3 application serves both sites (multi-tenant)

- Status: Accepted (to be confirmed by Essai 4, Milestone 3)
- Date: 2026-10-18
- Source: `docs/ai/01_ARCHITECTURE.md` §3, §6

## Context

`upwilling.fr` (academy) and `careerboost.upwilling.fr` (association) need content management,
shared accounts (Stratégie §8) and a common design system. The team is small; maintaining two
applications and two admin panels doubles the upgrade and security work.

## Decision

A single Next.js application with Payload CMS 3 embedded (`apps/web`) serves both sites.
The tenant is resolved from the request host only, through a static validated host→tenant map.
Content is separated with Payload's official multi-tenant plugin; `users` and `tenants` are global.

## Consequences

- One codebase, one admin, one account system shared by both sites.
- Tenant isolation becomes a security property of the code: every tenant-scoped collection needs
  an isolation test (read/create/update/delete across tenants must fail).
- A bug in shared code can affect both sites; fault isolation is handled at runtime by separate
  containers (ADR-004).

## Revisit when

Essai 4 (Task 3.6) shows the multi-tenant plugin cannot express a required rule, or isolation cannot be
tested reliably. Fallback: two apps in the same monorepo sharing the packages.

## Update 2026-12-02 — Task 3.2: the plugin in place

- `@payloadcms/plugin-multi-tenant@3.93.0` (official, same version as Payload). `tenants` (core) holds the two
  sites, created by a migration only, slugs immutable and equal to the host map's (`upwilling`, `careerboost`);
  creating or deleting a tenant is refused to everyone, and `cleanupAfterTenantDelete` is off.
- Tenant-scoped so far: `pages` (content) and `site-settings` (core, one document per site). `media` stays
  global until the page builder (Task 5.1, supervisor's choice). Users get the plugin's `tenants` list; nobody has
  access to every site by role until Task 3.3 (`userHasAccessToAllTenants` returns false).
- Visitors' reads: the plugin narrows logged-in users only, so the site front end reads through
  `content/server.ts`, which always filters by the tenant resolved from the host. Published content stays readable
  through the admin host's REST API by design (it is public).
- Observed limit: the plugin's tenant field is required in its validation (also for the Local API), not by a
  database constraint (the column is nullable).
- Tests: `tests/integration/tenancy.test.ts` (read/create/update/delete/move across sites, as each site's staff and
  as a visitor), `tests/e2e/pages.spec.ts` (same slug, two hosts).
- **Plugin bug found in the manual test** (3.93.0): the one-document-per-site view (`site-settings`) sent every user
  back to the dashboard, because the plugin registers its `GlobalViewRedirect` with `tenantsArrayFieldName` while
  the component reads `tenantArrayFieldName`. Fixed upstream in 3.94.0. Until we move there, a marked workaround in
  `payload.config.ts` (`passMultiTenantRedirectProps`) passes both names; delete it with the upgrade.
  **Removed 2026-12-02** with the move to Payload 3.94.2 (ADR-018): the plugin's own redirect works again; manual
  check repeated (a single-site editor opening « Réglages des sites » lands on their site's settings).

## Update 2026-12-10 — Essai 4 (Task 3.6): recommendation

`docs/phase0/essai-4.md`: the success criterion is met (isolation matrix, manual tests on recette), a Career Boost
volunteer edits Career Boost only, and accounts are shared by both sites. **Essai 4 recommends confirming this
decision**; the fallback (two apps) is not needed. The limits met are listed in the report; none needs custom
tenancy code. Status unchanged until the PO confirms at the Phase 0 decision session (Task 4.3).

## Update 2026-12-10 — M3 follow-up: duplicate site settings

The plugin's one-document-per-site rule rests on the unique index `site_settings_tenant_idx`; Payload reports a
violation as « Le champ suivant n'est pas valide : tenant ». A `beforeChange` hook on `site-settings` now refuses a
second document first, in French; the index stays the final guard. Listed as a limit in `docs/phase0/essai-4.md`.

## Update 2026-12-28 — Task 5.1: media belong to a site (provisional, PO unavailable)

- `media` is tenant-scoped like `pages`: editors add and change files of their sites, managers delete them. The files
  themselves are public, so anyone downloads any of them by address (`publicFilesOfEverySite`): one session covers
  both sites (ADR-006), and staff of one site must still see the other site's images.
- The migration adds a nullable `tenant_id` and changes no row: files uploaded before it keep working and have no
  site. Only a super admin sees them in the admin, and gives them one.
- **Plugin limit** (3.94.2): its automatic "same site only" filter covers `relationship` fields, **not `upload`
  fields**. Every upload field to a tenant-scoped collection must carry its own `filterOptions` (content
  `imageField`); Payload applies it to the picker and when the document is published. Tested in
  `tests/integration/page-builder.test.ts`.

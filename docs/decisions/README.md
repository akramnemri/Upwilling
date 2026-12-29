# Architecture Decision Records

One file per decision: `ADR-XXX-short-title.md` with context, decision, consequences, revisit-when.
The most recent ADR wins over older ADRs and over `docs/ai/*.md`. Superseding an ADR means writing a new one
and setting the old one's status to "Superseded by ADR-YYY".

| ADR | Title | Status |
|---|---|---|
| [001](ADR-001-monorepo-pnpm-turborepo.md) | Monorepo with pnpm workspaces and Turborepo | Accepted |
| [002](ADR-002-single-multitenant-app.md) | One Next.js + Payload app serves both sites | Accepted (Essai 4 confirms) |
| [003](ADR-003-single-vps-docker-caddy-cloudflare.md) | One VPS, Docker Compose, Caddy, Cloudflare | Accepted |
| [004](ADR-004-one-image-container-roles.md) | One image, several container roles | Accepted |
| [005](ADR-005-database.md) | PostgreSQL 18 (one container per stack) | Accepted (2026-10-20; compatibility re-checked in Task 3.1) |
| [006](ADR-006-accounts-sessions.md) | Accounts, sessions, admin access | Accepted (PO decision pending) |
| [007](ADR-007-jobs-queue.md) | Payload Jobs Queue in the worker | Accepted |
| [008](ADR-008-object-storage-r2.md) | Files and backups on Cloudflare R2 | Accepted |
| [009](ADR-009-content-source-of-truth.md) | Payload as content source of truth | Accepted |
| [010](ADR-010-analytics-umami.md) | Umami + server-side events | Superseded by 028 (server events and Metabase stay) |
| [011](ADR-011-payments-two-stripe-accounts.md) | Two Stripe accounts | Accepted (simulated until the accounts exist) |
| [012](ADR-012-email-brevo.md) | Brevo via worker jobs, Mailpit locally | Accepted |
| [013](ADR-013-errors-sentry-uptime.md) | Sentry EU + external uptime monitor | Accepted |
| [014](ADR-014-localization.md) | Localization `fr` + `en` from day one | Accepted (cost checked in M3) |
| [015](ADR-015-vlab-out-of-scope.md) | VLAB out of scope | Accepted |
| [016](ADR-016-git-branching.md) | Git workflow | Accepted |
| [017](ADR-017-recette-environment.md) | Recette on the same VPS, separate domain | Accepted |
| [018](ADR-018-pinned-versions.md) | Pinned versions | Accepted |
| [019](ADR-019-typescript-strictness.md) | TypeScript strictness options | Proposed (re-checked in Task 3.1) |
| [020](ADR-020-server-baseline.md) | Server baseline: OS, access, hardening | Proposed (supervisor to confirm) |
| [021](ADR-021-test-phase-hosting-oracle.md) | Test phase on an Oracle Cloud Always Free Arm VM | Superseded by 027 (never created) |
| [022](ADR-022-test-phase-recette-hosts.md) | Test-phase recette hosts under upwilling.fr | Accepted (test phase only; amends 017) |
| [023](ADR-023-edge-tls-cloudflare-caddy.md) | Edge TLS: Cloudflare origin certificate + Authenticated Origin Pulls | Accepted |
| [024](ADR-024-pull-based-deploys.md) | Pull-based deploys: image tags + deploy agent | Accepted |
| [025](ADR-025-test-phase-public-access-tailscale.md) | Test-phase public access to recette through Tailscale Funnel | Accepted |
| [026](ADR-026-database-backups-restore.md) | Encrypted database backups and restores into recette | Proposed (amends 008 for the test phase) |
| [027](ADR-027-test-phase-hosting-dev-server.md) | Test phase on the client's development server (recette only) | Accepted (supersedes 021; amends 020, 025, 026) |
| [028](ADR-028-analytics-own-counters.md) | Own daily page counters instead of Umami | Accepted (supersedes 010 for audience measurement; PO validates the CNIL self-assessment) |
| [029](ADR-029-official-documents-storage.md) | Official documents: private folder, checked downloads, no cache | Accepted for local and recette; production waits for the private bucket (amends 008) |
| [030](ADR-030-membership-receipts-pdfkit.md) | Receipts: pdfkit, frozen in the database | Accepted (numbering, wording, retention: PO to confirm) |
| [031](ADR-031-donations-without-account.md) | Donating without an account | Accepted (amends 01_ARCHITECTURE §8 for donations; the PO may reverse it) |
| [032](ADR-032-company-orders.md) | Company orders: seats held first, card only, all or nothing | Accepted provisionally (PO to confirm) |
| [033](ADR-033-online-courses-structure.md) | Online courses: published as a whole, trainers on drafts, private files | Accepted (provisional choices: PO to confirm) |
| [034](ADR-034-production-restore.md) | Restoring production: separate command, old database set aside | Accepted provisionally (completes 026) |
| [035](ADR-035-course-access.md) | Access to the online courses: an address, a personal link, one decision | Accepted provisionally (PO to confirm) |
| [036](ADR-036-pricing-rules.md) | Pricing rules: one reduction, off the price of a person, uses counted from the orders | Accepted provisionally (PO to confirm) |
| [037](ADR-037-invoices.md) | Invoices: a register the database protects, a tool that can be replaced | Accepted provisionally (PO and accountant to confirm; completes 011) |
| [038](ADR-038-learner-space.md) | Learner space: facts stored, progress computed, the personal link kept in a cookie | Accepted provisionally (PO to confirm) |
| [039](ADR-039-trainer-workflow.md) | Trainer workflow: a course is frozen while it is reviewed, and published as reviewed | Accepted provisionally (amends 006 and 033; PO to confirm) |
| [040](ADR-040-purchase-funnel.md) | Purchase funnel: events of our server, nobody followed | Accepted provisionally (completes 028; PO to confirm) |
| [041](ADR-041-course-markdown.md) | Markdown of the online courses: standard files, checked before they replace a lesson | Accepted provisionally (completes 009; PO to confirm) |
| [042](ADR-042-bank-transfers.md) | Bank transfers: an invoice to pay, seats kept for a while, money recorded by hand | Accepted provisionally (PO and accountant to confirm; completes 032 and 037) |
| [043](ADR-043-learning-events-retention.md) | Learning events: how far a course is followed, never by whom; retention in one place | Accepted provisionally (completes 028 and 038; PO to confirm) |
| [044](ADR-044-analytics-database.md) | Analytics database: monthly totals in a separate database, nobody in them | Accepted provisionally (completes 005, 028, 040 and 043; PO to confirm) |

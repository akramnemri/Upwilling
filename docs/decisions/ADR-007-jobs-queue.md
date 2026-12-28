# ADR-007 — Background jobs: Payload Jobs Queue executed by the worker container

- Status: Accepted
- Date: 2026-10-18
- Source: `docs/ai/01_ARCHITECTURE.md` §3, §5.3, §10

## Context

Emails, PDFs, webhook processing, exports and retention tasks must not block requests, and must survive
restarts and provider outages.

## Decision

Use Payload's built-in Jobs Queue, stored in the application database. The `worker` container
(`APP_ROLE=worker`, entry point `src/jobs/worker.ts`) initialises Payload through its Local API and runs
the queue. Web and cms containers only enqueue jobs.

## Consequences

- No Redis or external broker to operate.
- Jobs depend on the database (see ADR-005, placeholder).
- Jobs must be idempotent and have an explicit retry policy; failed jobs are visible in the admin.

## Revisit when

Job volume or latency requirements exceed what a database-backed queue handles comfortably.

## Update 2026-12-09 — Task 3.5a: failed jobs in the admin, retention

- Payload's `payload-jobs` collection is shown in the admin as « Tâches de fond » (group « Système »), through
  `jobs.jobsCollectionOverrides` (Payload 3.94.2, marked experimental by Payload: re-check on upgrades). Read-only,
  super admins only (plan D1); nobody creates, edits or deletes jobs there, cancelling stays super-admin only.
- A job's `input` and `log` are never shown nor returned to a request: an email job's input holds the recipient's
  address and a link with a live verification or reset token. Payload's runner uses the database adapter, so the
  worker is not affected; the virtual `taskStatus` comes out empty for the same reason.
- Retry policy unchanged (plan D2): `sendEmail` tries 6 times in all (5 retries, exponential backoff from 30 s), then
  the job stays with « En erreur » and is not retried.
- Retention (plan D3): Payload deletes completed jobs as soon as they finish (`deleteJobOnComplete`, default), so
  only failed jobs accumulate; the worker's daily maintenance deletes those 90 days after their last update.
- No alert on failed jobs yet (plan D4): it comes with error monitoring (Task 1.6b, Sentry).

## Update 2026-12-10 — Task 3.5b: cache revalidation across containers

Versions checked against the installed docs and source: Next.js 16.4.6 (`node_modules/next/dist/docs/`,
`server/web/spec-extension/unstable-cache.js`), Payload 3.94.2.

Findings that shaped the design:

- The app does not enable Cache Components (`cacheComponents`), so `'use cache'` / `cacheTag` are not available. The
  "previous model" applies: `unstable_cache(fn, keyParts, { tags, revalidate })`, invalidated with
  `revalidateTag(tag, profile)`. `unstable_cache` is not deprecated in 16.4.6; the docs still recommend it for
  non-`fetch` data. The one-argument `revalidateTag(tag)` is deprecated.
- `revalidateTag(tag, "max")` marks data stale: the next read gets the stale value and refreshes it in the
  background. If the refresh fails, the stale value stays. `{ expire: 0 }` would make the next read block instead.
- `export const dynamic = "force-dynamic"` sets `fetchCache: "force-no-store"`, which makes `unstable_cache` skip the
  cache entirely: cached routes must not use it. Reading `headers()` already renders the route per request.
- `unstable_cache` throws outside a Next.js server ("incrementalCache missing"): Payload hooks, jobs and tests call the
  uncached services; only pages call the cached ones.
- In `next dev`, a request with `Cache-Control: no-cache` (a hard reload) bypasses the data cache.

Decisions (plan, supervisor "Go, defaults"):

- D1 Data cache in each web container (Next.js' default cache handler: memory plus `.next/cache`, a tmpfs in the
  stacks, so empty after a restart). Pages stay rendered per request. A full-page cache (Cache Components or a
  per-site route segment) is left for the page builder (M5).
- D2 Shared secret = HMAC-SHA256 of `PAYLOAD_SECRET` with a fixed label, sent in `x-upwilling-revalidate-secret` and
  compared in constant time. Every container of a stack already holds `PAYLOAD_SECRET`, so no new variable; the
  header never carries `PAYLOAD_SECRET` itself.
- D3 `revalidateTag(tag, "max")`: the last good version stays online if the database or the refresh fails; the first
  visit after an edit still shows the old version.
- D4 Cached entries expire after 1 h anyway (`revalidate: 3600`), so a revalidation that never arrived heals.
- D5 `pages` (`afterChange`, `afterDelete`) and `site-settings` (`afterChange`). Tags `<site>:<collection>:<key>`:
  key = page slug, `*` for a site's list of published pages, `settings` for its settings. A page that is neither
  published nor was published queues nothing; a rename or a move refreshes both the old and the new tags.
- D6 Task `revalidate`: 6 tries in all, exponential backoff from 10 s, then « En erreur » in « Tâches de fond ».
  Queued inside the edit's transaction, one job per site.
- The worker calls `POST http://web-<site>:3000/api/internal/revalidate` with `Host: web-<site>:3000` (Node's `http`
  module: `fetch` cannot set Host). Route rules answer `/api/internal/*` only under the container's own service name
  (either site's locally, role "all"), never on a public host; Caddy also answers 404 for it. Locally the worker
  calls `http://localhost:3000`.
- Only slugs of published pages (from the cached list) reach the per-page cache, so random addresses cannot fill it.
- When one site runs several replicas, a shared cache handler replaces this (01_ARCHITECTURE.md §5.4).

## Update 2026-12-10 — Task 3.5c: per-site kill switches

Built on the 3.5b cache; no new API. Next.js 16.4.6 and Payload 3.94.2 unchanged.

Decisions (plan, supervisor "Go, defaults"):

- D1 Two switches now: `signUp` (« Inscriptions ouvertes », the first real kill switch) and `demoSection` (the
  roadmap's demo: the contact block of the home page). Checkout, membership, donations and forms get theirs when
  they are built (01_ARCHITECTURE.md §10.7). Defined in `core/features/definitions.ts`.
- D2 A group `features` (« Interrupteurs ») of checkboxes in `site-settings`, default on. The French messages are
  fixed in the code (`FEATURE_COPY`), to be validated by the PO.
- D3 Edited by the site's managers and super admins: the collection's existing `update: siteRole("manager")`, no
  field-level rule.
- D4 Off: the home page's contact block reads « Cette rubrique est momentanément indisponible. »; the sign-up page
  shows « Inscriptions fermées » with a link to log in, and the sign-up action refuses as well.
- D5 Fail-open: a missing settings document or value means on. A database failure with nothing cached means on;
  the fallback is returned outside `unstable_cache`, so it is never cached, and a stale cached value stays served
  while its refresh fails.
- D6 Pages read the switches through `getSiteFeatures` (`unstable_cache`, tag `<site>:site-settings:settings`,
  1 h expiry), so the first visit after a change still shows the old state. Server actions read
  `currentSiteFeatures` (no cache): switching sign-up off takes effect at once.
- D7 Migration `20261210_162953_site_features` (two boolean columns, `DEFAULT true` fills existing rows). No new
  dependency. The sign-up page lost `force-dynamic` (it would turn the data cache off); it still renders per
  request through the Host header.

## Update 2026-12-28 — Task 5.8a: switches that are off by default

Changes D2 and D5 above for the switches that need it; the existing ones behave as before.

- `FEATURE_DEFAULTS` (`core/features/definitions.ts`) holds one default per switch. It decides for a missing value,
  `null`, a missing document, settings that cannot be read, and the checkbox of a new document.
- `true` is the fail-open rule above. `false` means **off unless explicitly on**, for what must never start by itself.
  First use: « Mesure d'audience ».
- To add one: the name in `SITE_FEATURES`, its default, its texts in `FEATURE_COPY`, a line in `featuresFromSettings`, and a
  migration (`DEFAULT false` fills the existing rows).

## Update 2026-12-28 — a queue for payments

Measured on simulated payments: the worker took 5 jobs, then waited 10 seconds even when more were due, and failing
page refreshes went ahead of payment events in the shared queue. In a burst, a payment was applied 28 seconds after
its event. Checked in Payload's docs (Jobs Queue, Queues) and the source of the installed 3.94.2.

- Payment events go to their own queue, `payments`. At each pass the worker runs `payments` first (up to 5 jobs), then
  `default` (up to 5): emails, page refreshes and everything queued without a name. Payload gives no priority between
  queues, so the order is ours: `WORKER_QUEUES` in `src/jobs/run-jobs.ts`. **A queue missing from that list never runs.**
- A pass that filled either limit is followed at once by the next one; otherwise the worker waits 10 seconds as before.
  A failed job waits for its retry time and Payload leaves it out until then, so delayed retries cause no busy loop. While
  the database is down, the worker waits too.
- What remains: a payment that arrives during a pass waits for the end of that pass (about 5 seconds if page refreshes
  time out, more with a very slow mail server), or for the next pass within 10 seconds when the worker is idle.
- No migration: the queue's name is a value in an existing column. Payment events stored before the update stay in
  `default` and still run. « Tâches de fond » lists both queues.

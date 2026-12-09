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

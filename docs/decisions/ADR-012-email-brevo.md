# ADR-012 — Email: Brevo transactional, sent only from worker jobs; Mailpit locally

- Status: Accepted
- Date: 2026-10-18
- Source: `docs/ai/01_ARCHITECTURE.md` §3, §10

## Context

Transactional emails (verification, receipts, notifications) must not block requests and must survive
provider outages.

## Decision

- Brevo transactional email (free tier at launch).
- Emails are sent only from jobs executed by the worker (ADR-007), never inline in a request.
- Locally, Mailpit captures all emails.

## Consequences

- A Brevo outage is invisible to visitors; emails wait in the queue and are retried.
- Templates and sending live in the `notifications` module.

## Revisit when

Volume exceeds the Brevo free tier.

## Update 2026-12-07 — Task 3.4a: the sending chain in place

- Payload's official SMTP adapter, `@payloadcms/email-nodemailer` (ADR-018): Mailpit locally and on recette (its own
  container, nothing leaves the server), Brevo's SMTP relay in production once a human creates the account.
- Only the worker has SMTP settings. Requests call `queueEmail` (`notifications` module), which stores a `sendEmail`
  job; the worker sends it within about 10 seconds, retries 5 times with an exponential delay from 30 s, and keeps a
  failed job with its error. Each site sends under its own name (site settings), from one configured address.
- Templates are French, HTML plus text, rendered at send time.
- Open for Task 3.4b: Payload's own admin password reset sends inline; it must go through the queue too.

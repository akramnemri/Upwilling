# What we keep, and for how long (Task 9.1, DA-09)

Every place that holds personal data, how long it stays, and which daily step of the worker removes it.

- **Every period is a provisional default.** The PO, the accountant and the lawyer decide.
- The periods are in one file, `apps/web/src/modules/core/retention.ts`; the steps, in `apps/web/src/jobs/daily-steps.ts`.
- The exact wording of DA-09 is in the source PDFs, which are not in this repository. Assumption: know what is kept, and delete
  automatically what has no reason to stay.

**Rules of the steps:** once a day, safe to run twice, at most 500 rows a day for the new ones, logs hold counts only. **No step deletes a paid order, a
receipt or an invoice**: a test runs every step twenty years later and compares the tables (`tests/integration/retention.test.ts`).

## Removed automatically

| Data | Where | Kept | Step |
|---|---|---|---|
| Fingerprint of a visitor's IP address or account | `rate_limits` | Until the limit expires, a day at most for most of them | `rate-limits` |
| Failed jobs; an email job holds an address and a link | `payload_jobs` | 90 days (finished jobs go at once) | `old-jobs` |
| Messages, volunteers, company requests | `form_submissions` | 12 months after reception | `old-form-submissions` |
| Events, page counters (no person) | `analytics_events`, `analytics_page_views`, `analytics_referrers` | 13 months | `old-analytics-events`, `old-page-counters` |
| **New.** Account whose address was never confirmed | `users` | 30 days | `unconfirmed-accounts` |
| Name and address of a donor who did not pay | `orders` | 30 days | `unpaid-donors` |
| Company, contact, participants of an order nobody paid | `company_orders`, `orders` | 30 days after its end | `unpaid-company-orders` |
| Access to a course, never opened or without account | `enrollments` | 30 days after its end or withdrawal | `unused-enrollments` |
| **New.** Invitation without an end that nobody opened | `enrollments` | 12 months without a change, once its link is dead | `forgotten-invitations` |
| Lessons opened and finished | `lesson_progress` | 12 months after the last access to the course | `old-lesson-progress` |
| **New.** Steps of an access already counted | `course_access_steps` | As the events; at once with the access, a day at most after the account | `old-learning-steps` |

The three new steps remove what nobody can use any more: an account nobody can log in with, a dead link, a counter past its events.

## Ready, but switched off

These cannot be undone and nobody has decided the period. The code is written and tested, the worker does not run it. To start one:
confirm the period in `core/retention.ts`, move its line from `WAITING_STEPS` to `DAILY_STEPS`.

| Data | Where | Period proposed | Step |
|---|---|---|---|
| Who started a membership and never paid | `memberships`, `orders` | 12 months | `unpaid-members` |
| Who asked for a seat and never had it | `seat_reservations` | 12 months after the session | `old-reservations` |

The rows stay, without anybody's name.

## Never removed automatically

| Data | Where | Why |
|---|---|---|
| Paid orders: name, address | `orders` | Accounting, 10 years to confirm |
| Receipts and invoices, with their PDF | `receipts`, `invoices` | Accounting; the database itself refuses to delete an invoice |
| Paid memberships, gifts | `memberships`, `donations` | They follow their order. A gift names nobody |
| Orders by transfer still awaited, and their invoice | `company_orders`, `orders`, `invoices` | They end by themselves when the seats are freed; the 30 days start then. The invoice stays |
| Paid company orders: company, contact, participants, purchase order number, who recorded a transfer | `company_orders`, `company_orders_participants` | Accounting, and the training file (question 3) |
| Confirmed seats | `seat_reservations` | The training file (question 3) |
| Accesses to a course that were opened | `enrollments` | The training file (question 3) |
| Confirmed accounts | `users` | Until the person asks (question 4) |
| Open sessions of an account | `users_sessions` | Replaced at the next login. The only trace of a last visit (question 4) |
| Comments on a course and their author | `course_reviews` | Staff and trainers. They go with the course |
| Trainers' public pages, photos, news, pages and their former versions | `trainer_profiles`, `media`, `news`, `pages`, `_*_v` | Published by the staff, removed by the staff (question 5) |
| Contact and legal details of each site, bank details of the academy | `site_settings`, `commerce_settings` | The organisation's own, changed by its managers |
| Preferences and document locks of the staff | `payload_preferences`, `payload_locked_documents` | They go with the account |
| Payment events of Stripe | `stripe_events` | Ids, type and amount; no name |

`tenants`, `trainings`, `courses` and the other tables of content hold no personal data, except the link from a training or a course to its trainer.

## Outside the database

| Data | Kept |
|---|---|
| Backups | 35 days ([ADR-026](../decisions/ADR-026-database-backups-restore.md)). What a step removes is still in them until then |
| Containers' logs | By size, not by age: 3 files of 10 MB each. No name or address is logged |
| Exports of the courses | The last 30. No personal data |
| Analytics database ([ADR-044](../decisions/ADR-044-analytics-database.md)) | 13 months of totals, nobody in them. Replaced once a day: what a step deletes is gone from it at the next copy. Not backed up |
| Stripe, Brevo, Cloudflare | Their own rules: to check in each contract (human) |

## When a person asks

Nothing waits for a step. Each module has its functions to export and to erase (`docs/modules/*.md`, « Personal data »), and
deleting an account empties the links to it.

## Questions

| # | Who | Question | Until then |
|---|---|---|---|
| 1 | PO | Forget who never paid a membership after 12 months? | Step switched off |
| 2 | PO | Forget who never had the seat asked for, 12 months after the session? | Step switched off |
| 3 | PO, lawyer | How long is a training file kept: participants, confirmed seats, accesses to a course? | Nothing removed, no step written |
| 4 | PO, lawyer | Close an account nobody has used for years? After how long, and with which warning email? | Nothing removed. The date of the last login is not stored: it would have to be |
| 5 | PO | How long after leaving does a trainer stay on the site? | Removed by hand |
| 6 | Accountant | 10 years for paid orders, receipts, invoices? What then: delete, or empty the names? | Never removed |
| 7 | PO, lawyer | Are the periods of the first table right? | Applied as written |

## A new table with personal data

Add its line here, its period in `core/retention.ts` and its step in `jobs/daily-steps.ts`, in the same PR.

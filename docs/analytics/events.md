# Analytics events (Task 5.8, DA-01, DA-06)

Draft of 2026-12-28, before any code. The PO chooses the questions; the data analyst (to be named by the PO) validates
the list. **Every choice below is a provisional default, not a decision.** The wording of DA-01 to DA-09 lives in the
source PDFs, which are not in this repository: check this list against them.

Related: [ADR-028](../decisions/ADR-028-analytics-own-counters.md), [CNIL self-assessment](cnil-self-assessment.md),
[plan for Task 5.8](plan-5.8.md).

## Two separate stores

- **Page counters** receive page views only, from the browser: daily numbers, not one row per view.
- **The `analytics_events` table** receives business events, written by our server.

They are never joined and share no identifier: the CNIL's self-assessment tool excludes measuring conversion and linking
audience data with other processing.

## Career Boost launch

The site (academy or association) is known from the request host and stored with every event, so it is not repeated
under "Allowed properties".

| Event | Sent when | From | Allowed properties | Question it answers | Task |
|---|---|---|---|---|---|
| `page_view` (adds one to a counter, not stored as an event) | A public page is shown. Never on `/compte/*`, `/admin`, `/dev/*` | Browser | `path` without query or hash; `referrer_domain`, counted separately | Which pages are read, and which sites send visitors? | 5.8 |
| `volunteer_application_received` | The application is stored (a duplicate does not count) | Server | none | How many people apply each month? | 5.8 (form: 5.4) |
| `contact_message_received` | The message is stored (both sites; a duplicate does not count) | Server | none | How many people write to us each month? | 5.8 (form: 5.4) |
| `membership_checkout_started` | The membership and its order are saved, just before Stripe's page opens (reopening the page does not count) | Server | none | How many people start joining? | 5.8 (flow: 5.5) |
| `membership_activated` | The verified webhook has activated the membership (a payment « à rembourser » does not count) | Server | none | How many join or renew? | 5.8 (flow: 5.5) |
| `donation_checkout_started` | Our server has created the Stripe Checkout session | Server | `kind`: `one_off` or `recurring` | How many people start giving? | 5.8 (flow: 5.6) |
| `donation_received` | The verified webhook has recorded a payment | Server | `kind`: `one_off`, `recurring_first` or `recurring_next` | How many gifts, and do recurring ones continue? | 5.8 (flow: 5.6) |

Only `kind: one_off` can be recorded today; the other values come with monthly donations.

Memberships carry no plan: plans are created freely in the admin, so there is no fixed list. Amounts are left out on purpose:
an exact amount can point to one donor, and totals can be read from the payment records.

## Academy, later

Names are reserved, nothing is built in Task 5.8. `training` is the public slug of a training.

| Event | Sent when | From | Allowed properties | Question it answers | Task |
|---|---|---|---|---|---|
| `session_seat_reserved` | A seat is held | Server | `training`, `format` | Which sessions attract people? | 6.2 |
| `company_request_received` | An in-company request is stored | Server | `training` | Which trainings do companies ask for? | 6.3 |
| `order_checkout_started` | Checkout is created | Server | `training`, `format` | How many start buying? | 7.5 |
| `order_paid` | The order becomes paid | Server | `training`, `format` | How many finish? | 7.5 |
| `order_abandoned` | An unpaid order expires | Server | `training`, `format` | Where do we lose buyers? | 7.5 |
| `course_started` | A learner opens the first lesson | Server | `training` | Do buyers start? | 9.1 |
| `course_completed` | The completion rule is met | Server | `training` | Do learners finish? | 9.1 |

That makes 14 events in total. Catalogue pages are covered by `page_view`.

## Naming rule

- English, `snake_case`, `object_past_verb`: `donation_received`, not `newDonation` or `don_recu`.
- `page_view` is the only exception.
- 50 characters at most.
- A name never changes meaning. If the meaning changes, create a new name.
- Property names are `snake_case`; values come from a fixed list in code, or are true/false. Unknown properties are
  refused by the types and removed at run time.
- A new event needs a line in this file, in the same PR, with the question it answers.

## Never send

- Names, email addresses, phone numbers, postal addresses, IP addresses, user agents.
- Any identifier linked to a person: user, member, donor, order, form message, Stripe or session identifier, **even
  hashed**. A hash is pseudonymous, not anonymous.
- Free text: messages, motivations, search terms, comments, error messages.
- Full addresses with a query string or a hash (reset and verification links carry tokens there), and page titles.
- Exact amounts, dates of birth, health or disability information, uploaded files or their names.
- A page address that contains a person's name. `/formateurs/<slug>` is sent as `/formateurs/[slug]`; any later page
  about one person follows the same rule.

## Low volumes

A small association may receive one donation in a day. An event with a precise time could then be matched to one donor
by anyone who can read both tables. Provisional defaults: store the **day** (Europe/Paris), not the time; show events
as monthly counts; treat the table as if it could contain personal data (restricted access, deletion after 13 months).

## Questions for the PO and the data analyst

| Question | Provisional default |
|---|---|
| Which decisions will these numbers support? | The questions in the tables above |
| Do we need amounts? | No; use the payment records |
| Do we need to follow one person through a funnel? | No for Career Boost; decide for the academy at Task 7.5 |
| Do we need unique visitors, or are page views enough? | Page views only (see the [self-assessment](cnil-self-assessment.md)) |
| How long are events kept? | 13 months, enough to compare one month with the same month a year earlier |

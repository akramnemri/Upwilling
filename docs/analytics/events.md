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

Catalogue pages are covered by `page_view`.

## Academy, company orders (Task 7.5)

Built. They replace the three `order_*` names first reserved here, which were never recorded. Details:
[purchase-funnel.md](../modules/purchase-funnel.md), [ADR-040](../decisions/ADR-040-purchase-funnel.md).

| Event | Sent when | From | Allowed properties | Question it answers |
|---|---|---|---|---|
| `order_form_opened` | A buyer is shown the form (once per buyer, session and day) | Server | `training`, `session` | How many think of ordering? |
| `order_placed` | The order and its seats are saved | Server | `training`, `session`, `seats`, `payment`, `reduced` | How many order? |
| `order_payment_opened` | The payment page is open for the first time | Server | same | Does the payment page work? |
| `order_paid` | The payment is recorded and the seats confirmed | Server | `training`, `session`, `seats`, `payment`, `reduction` | How many finish? |
| `order_cancelled` | The order ends without a payment | Server | as `order_placed`, and `reason` | Where do we lose buyers, and why? |
| `order_to_refund` | Money must be given back | Server | as `order_paid`, and `reason` | How often do we fail a buyer who paid? |

Here `training` and `session` are the catalogue's ids: an address can change, an id cannot. The events of an order all carry the day
it was placed. `reduced` is yes or no; the kind, which may say that the buyer is a member, is recorded only once paid.

## Academy, online courses (Task 9.1)

Built. Details: [lms.md](../modules/lms.md), [ADR-043](../decisions/ADR-043-learning-events-retention.md). Each one is counted once per
access, all of them dated with the first day of the month the access was opened in.

| Event | Sent when | From | Allowed properties | Question it answers |
|---|---|---|---|---|
| `course_access_opened` | A learner opens the access with the personal link | Server | `course` | How many can follow the course? |
| `course_started` | The first lesson is shown | Server | `course` | Do they start? |
| `course_progressed` | A quarter, half or three quarters of the lessons are finished | Server | `course`, `percent`: 25, 50 or 75 | Where do they stop? |
| `course_completed` | Every lesson online is finished | Server | `course` | Do they finish? |
| `course_access_ended` | The access is over | Server | `course`, `outcome`: `finished`, `unfinished` or `withdrawn` | Did they have enough time? |

`course` is the course's id. These events are left out of the admin's list and of the API, for everybody: only the screen « Suivi
des cours » reads them, added up.

## Naming rule

- English, `snake_case`, `object_past_verb`: `donation_received`, not `newDonation` or `don_recu`.
- `page_view` is the only exception.
- 50 characters at most.
- A name never changes meaning. If the meaning changes, create a new name.
- Property names are `snake_case`; values come from a fixed list in code, are true/false, or are whole numbers with a limit. Unknown properties are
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
| Do we need to follow one person through a funnel? | No, on both sites (Task 7.5, ADR-040) |
| Do we need unique visitors, or are page views enough? | Page views only (see the [self-assessment](cnil-self-assessment.md)) |
| Do trainers read how their courses are followed? | No (Task 9.1, ADR-043) |
| How long are events kept? | 13 months, enough to compare one month with the same month a year earlier |

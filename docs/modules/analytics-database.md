# Analytics database (Task 9.2, DA-07)

Monthly figures of both sites, for a data analyst. Nobody is in them: no person, no company, no order. Why it is made this way:
[ADR-044](../decisions/ADR-044-analytics-database.md). To create it: [runbook](../runbooks/analytics-database.md).

## For the analyst: five rules before reading a number

1. **An empty cell means « fewer than 10, maybe none »**, never zero. Do not replace it by 0.
2. **Numbers are rounded to tens, amounts to 100 €.** Do not add up many small lines, and do not read a change of 10 as a trend.
3. **« autres »** adds up what is too small to be named, and the trainings that are not published. If it is itself too small, it is empty.
4. **An amount is empty** when fewer than ten different people or companies paid, or when one of them paid more than half.
5. **Only finished months**, from four days after their end, except `page_views` and `referrers`. The copy covers 13 months, this one
   included, and is replaced once a day.

Events (`site_activity`, `order_funnel`, `course_progress`) exist only for the time « Mesure d’audience » was switched on for the site. A
missing line means that nothing was counted. The same thing may be counted twice in two ways (`orders_paid` and `paid_orders.orders`): the
months differ, so the numbers do too.

The tables are in the schema `stats`. Each table and column has a short description in French, which Metabase displays.

## Tables

*(tens)*: rounded to tens, empty under 10. *(amount)*: rounded to 100 €, rule 4.

### `copy_info`

The copy itself: one line.

| Column | Type | Meaning |
|---|---|---|
| `copied_at` | timestamp with time zone | When the copy was made. If it is more than two days old, the copy is failing |
| `first_month` | date | First month covered |
| `last_month` | date | Last finished month. Later months appear in the page counters only |

### `trainings`

The trainings published on the site today.

| Column | Type | Meaning |
|---|---|---|
| `training` | text | Address of the training (`/formations/<training>`): the key used in the other tables |
| `title` | text | Public title, in French |
| `theme` | text | Theme |
| `level` | text | Level |
| `format` | text | `onSite`, `remote` or `hybrid` |
| `duration_hours` | numeric | Length in hours |
| `on_quote` | boolean | True when the price is on request |

### `page_views`

Pages seen, current month included.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `site` | text | `upwilling` (academy) or `careerboost` (association) |
| `page` | text | Address of the page. Trainers' pages are all counted as `/formateurs/[slug]`. « autres »: the small ones |
| `views` | integer | Pages seen, not visitors: one person may count several times *(tens)* |

### `referrers`

Where visits come from, current month included.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `site` | text | `upwilling` (academy) or `careerboost` (association) |
| `domain` | text | Site the visitor came from. « autres »: the small ones, and those past the daily limit |
| `visits` | integer | Visits from it. Visits without a known origin are not counted *(tens)* |

### `site_activity`

Forms, memberships and gifts, as counted by the site.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `site` | text | `upwilling` (academy) or `careerboost` (association) |
| `volunteer_applications` | integer | Volunteer applications received *(tens)* |
| `contact_messages` | integer | Contact messages received *(tens)* |
| `memberships_started` | integer | Memberships whose payment was started *(tens)* |
| `memberships_paid` | integer | Memberships paid. Counted by the event; the table `memberships` counts the payments *(tens)* |
| `donations_started` | integer | Gifts whose payment was started *(tens)* |
| `donations_received` | integer | Gifts received *(tens)* |

### `order_funnel`

Where companies stop when they order. The month is the one the order was **placed** in, for every column.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `training` | text | Key of `trainings`, or « autres » |
| `forms_opened` | integer | Order form shown, once per buyer, session and day *(tens)* |
| `orders_placed` | integer | Orders placed *(tens)* |
| `placed_by_transfer` | integer | Among them, to be paid by transfer (they have no payment page) *(tens)* |
| `payment_pages_opened` | integer | Card payment pages opened *(tens)* |
| `orders_paid` | integer | Orders paid, seats confirmed *(tens)* |
| `paid_with_reduction` | integer | Among them, with a promo code, a member's or a group's price *(tens)* |
| `cancelled_by_buyer` | integer | Given up by the buyer *(tens)* |
| `cancelled_unpaid` | integer | Not paid in time *(tens)* |
| `cancelled_with_session` | integer | The academy cancelled the session *(tens)* |
| `to_refund` | integer | Money to give back, whatever the reason *(tens)* |

### `paid_orders`

What companies paid. The month is the one of the **payment** (for a transfer, the month it was recorded).

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `training` | text | Key of `trainings`, or « autres » |
| `orders` | integer | Orders paid. An order refunded later still counts *(tens)* |
| `seats` | integer | Seats bought *(tens)* |
| `amount_euros` | integer | Amount paid, refunds not deducted *(amount)* |

### `session_seats`

Sessions open to all, by the month they **start** in.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `training` | text | Key of `trainings`, or « autres » |
| `sessions` | integer | Sessions, exact number: they are on the site. Cancelled ones and drafts are left out |
| `seats_offered` | integer | Their seats, exact number |
| `seats_taken` | integer | Seats confirmed *(tens)* |

### `course_progress`

How far online courses are followed. The month is the one the access was **opened** in, for every column.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `training` | text | Training the course belongs to |
| `accesses_opened` | integer | Accesses opened with the personal link *(tens)* |
| `started` | integer | First lesson seen *(tens)* |
| `reached_25` | integer | A quarter of the lessons finished *(tens)* |
| `reached_50` | integer | Half of them *(tens)* |
| `reached_75` | integer | Three quarters *(tens)* |
| `completed` | integer | All of them. Declared by the learner, not proof of attendance *(tens)* |
| `ended_unfinished` | integer | Access over, or withdrawn, before the end of the course *(tens)* |

### `memberships`

Memberships of the association, by month of payment.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `memberships` | integer | Memberships paid *(tens)* |
| `renewals` | integer | Among them, renewals *(tens)* |
| `amount_euros` | integer | Amount paid *(amount)* |

### `donations`

Gifts to the association, by month of payment.

| Column | Type | Meaning |
|---|---|---|
| `month` | date | First day of the month, in Paris time |
| `donations` | integer | Gifts received *(tens)* |
| `amount_euros` | integer | Amount received *(amount)* |

## Never there

Names, addresses, messages, references, numbers of invoices and receipts, ids of accounts, orders, sessions or events, exact days, titles
of courses and of unpublished trainings, and `course_access_steps` (who reached which step).

## Code

In `apps/web/src/modules/analytics/database`: `tables.ts` (the allow-list), `source.ts` (the questions asked to the application's database),
`small-numbers.ts` (rounding, grouping), `copy.ts` (the writing). The worker runs it after the daily steps (`jobs/worker.ts`). The database and
its roles are created by `db-setup` in `infra/server/compose.base.yaml`.

**To add a column:** add it to `tables.ts` and to `source.ts`, and explain it here (a test checks this file). Pass every number about people
through `publishCounts` or `publishPayments`. Ask first: with the other columns, does it single somebody out? The next copy rebuilds the table.

## Personal data

None in the copy. Payers are told apart inside a query, by a number that means nothing elsewhere. What the retention steps or a
person's request delete leaves the totals at the next copy.

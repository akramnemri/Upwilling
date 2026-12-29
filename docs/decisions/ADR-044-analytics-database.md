# ADR-044 — Analytics database: monthly totals in a separate database, nobody in them

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 9.2 (DA-07), ADR-005, ADR-026, ADR-028, ADR-040, ADR-043

The exact wording of DA-07 is in the source PDFs, which are not in this repository. The roadmap says « nightly pseudonymised copy ».
**Assumed:** an analyst needs figures to explore, not people to follow. To check against the PDFs (question 1).

## Context

An analyst will explore the figures with Metabase (Task 9.3). On the application's database, any such tool would reach names,
addresses and orders. A copy with one row per person under a made-up number would still be personal data: with few orders, a session,
a number of seats and a day are enough to recognise one.

## Decision

1. **A database `analytics`, on the same PostgreSQL server**, one per stack. No new container, no new cost.
2. **Two roles.** `analytics_writer`, used by the worker only, writes in the schema `stats`. `analytics_reader` reads it. Neither can
   open the application's database: PostgreSQL lets every role connect to every database by default, so that right is taken back.
3. **Totals by month, and by training when it is published.** Never a row per person or per order, never a day, a session or a
   reference. Titles of unpublished trainings and of courses stay out: they may name a client.
4. **Small numbers are hidden.** Counts are in tens, and empty under 10, zero included. Trainings, pages and domains too small are
   added up under « autres ».
5. **Amounts are stricter.** Ten different payers (those whose account or address was erased count for none), none of them making more than half, rounded to 100 €. No general total is given: the
   small lines could be subtracted from it.
6. **Finished months only**, four days after they end, except page views and referrers. With the current month, two copies compared
   would give the order of the day.
7. **A copied month should not change.** An order counts in the month it was paid whatever happens next, refund included. A transfer
   counts in the month a manager **recorded** it, not the month it arrived (new column `company_orders.payment_recorded_at`): written down
   late, it would otherwise change a month already published, by its own amount. Freezing published months was the other way; it would
   have needed a memory of them, and what is deleted at the source would have stayed in the copy.
8. **The allow-list is in code** (`modules/analytics/database/tables.ts`). The worker drops any table or column of `stats` that is not in it.
9. **Everything is replaced every day, in one transaction**, after the retention steps. `DELETE`, not `TRUNCATE`, which could show an
   empty table to a reader ([PostgreSQL 18, 13.6](https://www.postgresql.org/docs/18/mvcc-caveats.html)).
10. **Same 13 months as the events**, for every table.
11. **Off by default.** Without its variable: no database, no role, no copy. A failure is logged and tried again an hour later, apart
    from the other daily steps.
12. **Not backed up.** The next copy rebuilds it.

Checked in the PostgreSQL 18 documentation on 2026-12-29: default rights of `PUBLIC`
([5.8](https://www.postgresql.org/docs/18/ddl-priv.html)), `ALTER DEFAULT PRIVILEGES`, `ALTER ROLE ... IN DATABASE`. The driver is the
one of Payload's adapter: no dependency added.

## Alternatives

- **One pseudonymised row per person or order:** see the context. Not built; question 1.
- **A read-only role with views in the application's database:** one wrong right and everything is readable.
- **A second PostgreSQL server:** better isolation of the load, more memory. To do if the analyst's questions slow the sites.
- **A schedule with cron:** the worker already runs daily steps.

## Consequences

- While volumes are small, many cells are empty. That is the point; the managers' screens show more.
- Numbers do not add up exactly, and a change of 10 may be one event.
- **What remains:** counts of the funnel and of the courses may still cross a ten in a finished month, when an order ends late or a
  learner goes on. It says that something happened, not to whom. The same is true if an analyst keeps every copy.
- « Nightly » means once a day, at the hour the worker last started.
- Changing the list drops and rebuilds the table concerned at the next copy. A question saved in Metabase on a removed column breaks.

## Questions for the PO

| # | Question | Until then |
|---|---|---|
| 1 | Does DA-07 really need one row per person, under a pseudonym? For which decision? It would be personal data: legal basis, information of the people, shorter retention | Not built |
| 2 | Are 10 people, tens and 100 € the right thresholds? | Applied |
| 3 | Is 13 months enough for orders, memberships and gifts, or are several years needed? | 13 months |
| 4 | Who will hold the reader's password, and under which commitment? | Nobody |

## Revisit when

The PO answers question 1, volumes grow enough for weeks instead of months, or Metabase arrives (Task 9.3).

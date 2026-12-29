# ADR-040 — Purchase funnel: events of our server, nobody followed

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 7.5 (DA-02), ADR-028, ADR-032, ADR-036, [CNIL self-assessment](../analytics/cnil-self-assessment.md)

## Context

The academy wants to know where companies stop when they order seats. ADR-028 left one question for this task: do we need to
follow one person through the funnel? Our audience measurement runs without consent only while it measures no conversion and is
joined with nothing else.

## Decision

1. **Six events of our own server**, in the existing `analytics_events` table, with its switch, access and 13 months: form
   opened, order placed, payment page opened, paid, cancelled (given up, expired, session cancelled), to refund. Nothing runs in
   the browser; no cookie.
2. **Nobody is followed.** No subject hash. The steps are totals, compared with each other.
3. **An order's events are written in the transaction that changes the order**, by the only function that changes its state. A
   retry that changes nothing counts nothing. A savepoint keeps a failed count from costing the order.
4. **They are dated with the day the order was placed**, not the day of the change. The steps of a month are then about the same
   orders, and abandonment is read from how each order ended, never guessed from a silence.
5. **The form is counted once per buyer, session and day.** The rate limits' table keeps a keyed hash of the buyer and the
   session until the end of the day; the event does not carry it.
6. **« Training seen » stays the page counter of ADR-028.** An event made by our server would also count visitors who refused the
   measurement, since their choice lives in their browser. The screen shows the counter's number apart and rounded, and works out
   no loss from it.
7. **The kind of reduction is recorded only once the order is paid.** Before that, only whether there was one: an unpaid order
   forgets « Tarif membre » after 30 days, and a 13-month event about the same session and seats would remember it.
8. **A screen in the admin** (`/admin/parcours-achat`) for super admins and the academy's managers. Exact numbers, except page
   views: these readers already see every order.

9. **An event says how the order is paid, by card or by transfer** (added with Task 7.3, ADR-042). A transfer has no payment page, and
   none is counted. That step and its loss are about the orders by card only, and the screen says how many are by transfer. An awaited
   transfer is not a loss: it becomes one when its order ends without the money. An event without this property is by card.
10. **An order by transfer that a manager ends counts as not paid in time**, not as given up by its buyer: the manager ends it because
    the money did not come.

## Alternatives

- **Read the orders, record nothing:** no event to lose, but no opening of the form, and an order's history is not kept.
- **A hash per buyer:** a real path for each person, but personal data, and a new legal question for little.
- **A « training seen » event from the server:** simpler steps, but it ignores refusals.
- **Compare page views with orders:** it is measuring conversion, which the self-assessment excludes.

## Consequences

- The steps are not one group of people: 10 forms and 5 orders may be 10 buyers, or 5 who came back the next day.
- With few orders, session, seats and day are enough to recognise one in the orders' list. Only people who can read that list read
  the events. **To settle again before copying them to the analytics database (M9).**
- An order placed while the switch is off, and paid once it is on, is counted as paid only. The screen never shows a negative loss.
- Staff who try the form are counted like buyers.

## Revisit when

The PO wants paths per person (consent), individuals may pay online, or M9 copies the events elsewhere.

# Module `analytics` — server events (Task 5.8a)

Counts what our own server does, without personal data ([ADR-028](../decisions/ADR-028-analytics-own-counters.md)).
Code: `apps/web/src/modules/analytics`. Page counters and the report come with Task 5.8b, membership and donation events
with 5.8c ([plan](../analytics/plan-5.8.md)).

## What is recorded

| Event | When |
|---|---|
| `volunteer_application_received` | A volunteer application is stored (a duplicate does not count) |
| `contact_message_received` | A contact message is stored (same) |

In-company requests are not counted yet: their event name is only reserved in [events.md](../analytics/events.md).

One row in `analytics_events` holds the site, the event name, the **day in Paris** (stored as noon UTC, never the real
time) and the allowed properties, none for now. No identifier, not even hashed.

## Rules

- **Off by default.** Nothing is recorded until the site's « Mesure d'audience » switch (« Réglages du site » →
  « Interrupteurs ») is turned on. Missing or unreadable settings count as off. In production it stays off until the PO signs
  the [self-assessment](../analytics/cnil-self-assessment.md).
- **Append-only.** Only the application writes, as the system. Nobody creates, changes or deletes an event through the
  admin or the API. Managers read their own site, super admins both; editors, trainers, accounts and visitors nothing.
- **Never costs the change it counts.** The event is written in the caller's transaction, inside a savepoint: if it
  fails, a warning is logged (`analytics.record`) and the message is still saved.
- **13 months.** The worker deletes older events once a day (`EVENT_RETENTION_MONTHS`, provisional: PO to confirm).

## Adding an event

1. Add its line to [events.md](../analytics/events.md) first, with the question it answers.
2. Add it to `ANALYTICS_EVENTS` with its French label and allowed property values, then create the migration (the
   name is a database enum).
3. Call `recordEvent(req, tenant, event)` from `modules/analytics/server`, with the `req` of the transaction that makes the
   change, and await it. Unknown properties are refused by the types and removed at run time.

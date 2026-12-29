# ADR-043 — Learning events: how far a course is followed, never by whom; retention in one place

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 9.1 (DA-03, DA-09), ADR-028, ADR-035, ADR-038, ADR-040

The exact wording of DA-03 and DA-09 is in the source PDFs, which are not in this repository. **Assumed:** DA-03, know where learners
stop; DA-09, know what is kept and delete it on time. To check against them.

## Context

ADR-038 says that nobody at the academy sees a learner's progress. The academy still needs to know which course loses its people, and
where. A course may have a single learner, and managers see who has access to what, and since when: an event « lesson 3 finished, on
the 12th » would be about somebody.

## Decision: learning events

1. **Five events, in `analytics_events`**, with its switch and its 13 months: access opened; course started; a quarter, half and three
   quarters done; course finished; access over (finished, not finished, withdrawn). They carry the course, nothing else.
2. **Quarters, not lessons.** They say where people stop, which is the question. A lesson's number would say more about each person,
   and would change meaning whenever a lesson is added.
3. **Dated with the month the access was opened in**, stored as its first day. Not the day of study, nor the day somebody joined.
   The steps of a month are then about the same accesses, as an order's events are in ADR-040.
4. **Once each, thanks to a small table.** `course_access_steps` keeps which steps of an access were counted; its key refuses a second
   one, whatever the tabs and retries. An access whose opening was not counted has no later step, so shares never pass 100 %.
   It says how far a person went: no screen or API shows it, a person's export contains it, and it goes with the access, with the
   person's progress or account, or with the events of its month.
5. **Written in the transaction of the change, in a savepoint**, as every event: a failed count costs the learner nothing.
6. **Nobody reads these events one by one**, super admins included: the list and the API leave them out. Only the screen reads
   them, added up.
7. **The screen « Suivi des cours »** (`/admin/suivi-cours`), for super admins and the academy's managers:
   - under **10 people**, only the course's name;
   - from 10, shares rounded to tens, and never « 0 % » or « 100 % » but « 10 % ou moins » and « 90 % ou plus »: « everybody » or
     « nobody » says something about each person;
   - no choice of month or group: comparing two views could single somebody out;
   - the number of accesses is exact, since the same readers can count them in « Accès aux cours ».
8. **Not for trainers.** They know their learners by name, often in small groups. The PO may open it to them.

## Decision: retention

1. **One inventory** ([retention.md](../analytics/retention.md)), **one file of periods** (`core/retention.ts`), **one list of steps**
   (`jobs/daily-steps.ts`). A test runs all of them, twenty years later, on paid orders, receipts and invoices: nothing changes.
2. **Three gaps filled**, on data nobody can use any more: accounts never confirmed (30 days), forgotten invitations (12 months),
   steps already counted (with their events).
3. **Two steps written but switched off**, since they cannot be undone and nobody has decided the period: memberships never paid,
   seats never obtained.
4. **No step for what has legal weight:** training files, unused accounts, accounting. They are questions in the inventory.

## Alternatives

- **Read `lesson_progress` for the screen, record nothing:** no event, but the figures would vanish with the progress, and M9's
  database would need a copy of personal data.
- **One event per lesson:** precise, but recognisable (above).
- **A hash per learner:** a real path, but personal data.
- **Show small numbers to managers:** they already see the accesses, not the progress; ADR-038 promises it.

## Consequences

- A course needs 10 accesses in 13 months before it shows a figure. A session of 8 people never will by itself.
- Someone still studying counts as stopped where they are. The screen says so.
- « Finished » is what the learner declares, not an attendance proof.
- Accesses opened while the switch is off are never counted.
- Direct access to the database still allows joining `course_access_steps` with accounts, as `lesson_progress` does. **To settle again
  before copying anything to the analytics database (9.2): copy the events, not that table.**
- Adding a lesson to a course does not take back a step already counted.

## Revisit when

The PO wants trainers to read the screen, small groups need another way to give their opinion, or 9.2 copies the events.

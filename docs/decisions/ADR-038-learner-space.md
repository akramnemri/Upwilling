# ADR-038 — Learner space: facts stored, progress computed, the personal link kept in a cookie

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 8.3 (AC-04), ADR-028, ADR-033, ADR-035
- Checked against Payload 3.94.2 and Next.js 16.4.6 (installed documentation and source)

## Context

A learner needs to find their courses, see where they are and go on, while lessons are added, moved, held back or removed. And
a person who opens a personal link without being logged in lost it on the way through the login or the sign-up.

## Decision

1. **Two facts are stored per account and lesson**: when it was last opened, when it was finished. Percentages, « terminé » and
   « Reprendre » are computed from the lessons online when the page is shown, so no change of a course can make them wrong. A
   finished course that gets a new lesson is no longer finished; a lesson taken offline stops counting, and counts again when it returns.
2. **A plain table, `lesson_progress`, unknown to Payload**, like the page counters (ADR-028): no admin list and no API can show
   who studies when. Its key is the account and the lesson, and each write is one statement: two tabs neither lose nor double
   anything. The form sends the wanted state, never « the other one ». Deleting an account or a lesson deletes its rows.
3. **`followedCourseIds` stays the only decision** (ADR-035). The pages and the progress ask it, then read with the person's own
   rights. Enrollments are read only to explain: the dates, « à venir », « terminé », « retiré ».
4. **Showing a lesson remembers it.** It is the one write made by a visit, harmless and repeatable. Next.js does not render this page for links that are merely on
   screen, as long as no `loading.tsx` stands above it; a browser test checks it.
5. **The link's secret goes into a cookie at once.** `/compte/cours/lien?token=…` stores it (no script reads it, this site's account
   pages only, 24 hours) and leads to a page with a clean address. The secret is then in no form, referrer, login address or later log line.
6. **No address says where a login leads.** The destination is in a second cookie our server writes, and only a plain path under
   `/compte` is followed. There is no `?next=` to abuse. The login does not know the courses.

## Alternatives

- **`/compte/connexion?suite=…`:** usual, but the secret would travel in more addresses, and each reader of the parameter must check it.
- **A Payload collection for the progress:** types and an admin list for free, but its updates read then write, and the list would show each
  person's activity to managers without anybody having asked for it.
- **Storing the percentage:** wrong as soon as the course is published again.
- **« Reprendre » after the last finished lesson only:** no write on a visit, but wrong for people who never press the button.

## Consequences

- Progress is what the person says they finished, not a proof of attendance.
- Opened on another device or after 24 hours, the login no longer leads to the link; the one in the email still works.
- A course page reads the lessons of the course, a few dozen at most.
- The trainer's or the manager's view of the progress, if wanted, needs its own page and rule.

## Provisional choices, for the PO

« Terminée » is declared by the learner; progress erased 12 months after the last access to the course ended; ended and withdrawn
accesses stay listed, with the reason in one sentence; nobody at the academy sees the progress.

## Revisit when

Quizzes or certificates need a proof; funders ask for evidence of attendance; the trainer needs to follow a group.

# ADR-032 — Online courses: published as a whole, trainers on drafts only, private files

- Status: Accepted (provisional choices listed below: PO to confirm)
- Date: 2026-12-28
- Source: roadmap Task 8.1 (AC-13), `docs/phase0/essai-5.md`, `docs/ai/01_ARCHITECTURE.md` §8 and §12
- Checked against Payload 3.94.2 (documentation and installed source)

## Context

Essai 5 proved that Payload carries courses, modules and lessons, and listed traps. This task rebuilds them cleanly,
before learners (8.2, 8.3), the review workflow (8.4) and the Markdown import (8.5).

## Decision

1. **Three collections**, `courses`, `modules`, `lessons`, on the academy only. A module never changes course; a lesson
   changes module within its course. `lessons.course` is copied from the module, so every access rule reads one field.
2. **A course is published as a whole.** Managers publish the course; its modules and lessons follow in the same
   transaction. A module or lesson is never published alone, whoever asks. « Ne pas publier » keeps a lesson back. One
   incomplete lesson refuses the whole publication and is named in the message. The button is ours
   (`PublishCourseButton`): Payload's own is off while the course itself has no change, even if its lessons have.
3. **What is online changes only by that publication.** In Payload, a save without `draft: true` writes the live
   document. A hook forces the flag: for trainers on courses, for everyone on modules and lessons. Restoring an old version
   reads its flag before any hook, so it is refused unless it is « en brouillon ». (The spike had missed that path.)
4. **The course's trainer is a right, not content.** A draft save stays out of the main row, which the access rules
   read; the trainer is copied there at once. Otherwise a new trainer would wait for a publication, and the former one
   would keep access until then. Payload's own check of the field is off: it reads accounts with the rights of the
   person publishing, and managers may not read them, so they could not publish at all.
5. **A trainer's account lists the academy as its site.** The multi-tenant plugin refuses any write to an account without
   the site. The row gives no staff right (`siteIdsWithRole` needs the `staff` role). The spike switched the plugin's rules
   off instead; here they stay on, as a second lock.
6. **Order is a number**, filled in with « last » when left empty. Payload's drag and drop (`orderable`) computes the new
   place from the live rows, but our order is a draft until publication: the result would be wrong.
7. **Course files are private**, images included, in a collection and folder of their own (`COURSE_FILES_DIR`), with
   ADR-029's rules: outside the public media, no cache, production refuses uploads until the private bucket exists. The
   application also refuses a folder inside `DOCUMENTS_DIR`, which the association's container reads. A file has no draft,
   so a trainer adds files but does not replace or delete one: it could be in an online lesson.
8. **Two blocks avoid third parties.** Code is typed in a plain text area: Payload's code editor loads its program from
   `cdn.jsdelivr.net`. A video is a link to YouTube or Vimeo, rebuilt from its id, not a player, which would contact the
   provider before the reader agrees. Stored data would be the same with either.

## Alternatives

- **Publish each lesson separately:** simpler code, but learners could see half of a revision, and one click per lesson.
- **Modules and lessons as a list inside the course:** native drag and drop, but one huge document, one version of it
  per saved lesson, and two people could not work on two lessons.

## Consequences

- Publishing a course updates each of its modules and lessons: about one second for dozens of them, by a manager.
- A lesson held back after being online stays online in its last published version.
- Learners (8.2) have no site: `read` gets a learner rule, and the plugin's condition is lifted for them only.

## Provisional choices, for the PO

Whole-course publication; managers publish, editors see nothing; only a super admin assigns a trainer (managers cannot
read the list of accounts: a personal-data decision, Task 8.4); no tables in lessons; YouTube and Vimeo only.

## Revisit when

The private bucket exists (8.2); the PO asks for embedded videos (consent needed) or per-lesson publication.

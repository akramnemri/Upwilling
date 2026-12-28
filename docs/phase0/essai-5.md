# Essai 5 — Minimal LMS on Payload

- Phase 0, Essai 5. Roadmap milestone M4, Task 4.1. Written 2026-12-28, on `develop` = `d3475c7`, Payload 3.94.2.
- **Result: conclusive.** Payload carries the whole chain: a trainer drafts, staff review and publish, an enrolled
  learner reads the lesson, downloads its file and records progress. No separate LMS and no new dependency is needed.
- **Recommendation: build the minimal LMS on Payload (M8)**, with the changes listed under "What to build differently".
  The decision belongs to the Phase 0 session (Task 4.3).
- The spike code is on `spike/essai-5-lms` and is **never merged** (draft PR #56, for CI only). M8 rebuilds it cleanly.
- VLAB is out of scope (ADR-015): the lesson shows a disabled placeholder only.

## What was built

Six academy-only collections (`courses`, `modules`, `lessons`, `enrollments`, `progress`, `course-files`), the review
workflow, a lesson editor with four blocks, a Markdown import and export, a bare learner page and a private download:
about 1,300 lines, plus about 420 lines of integration tests. All data is synthetic.

## The questions

| Question | Answer | Evidence |
|---|---|---|
| Can a trainer be limited to drafts of their own courses? | **Yes.** Another trainer's courses, modules, lessons and files are invisible and refused. The admin shows a trainer no "Publier" button. | `lms.test.ts` « a trainer »; admin check |
| Do review states work with Payload's drafts? | **Yes, with our own code.** `submitted`, `changesRequested` and `approved` are a field; "published" is Payload's own status. The Payload pages we read describe no built-in review workflow; their menu lists "Publishing Workflows" under Enterprise, which we did not evaluate. | `review.ts`, `lms.test.ts` « the review… » |
| Can a published course be revised without going offline? | **Yes.** Learners keep the live version until the new one is approved and published. | Same test; admin API check |
| Do rich lessons work? | **Yes.** Code (language, file name), callout, private file and disabled VLAB placeholder, as visual blocks in the editor. | Editor and learner page checks |
| Can Markdown be imported? | **Yes, for text, lists, links, quotes, code and blocks.** Importing, exporting and importing again gives the same text. | `lms.test.ts` « Markdown » |
| Is content protected? | **Yes.** No enrollment, a revoked or an expired one gives a 404 for the lesson and its file. Career Boost staff see nothing. | `lms.test.ts`, HTTP checks |

## What we learned the hard way

1. **Payload's documented rule for "may edit drafts only" does not fit us.** It is checked against the latest version, so it
   locks a trainer out of a course as soon as it is published.
2. **A save without the draft flag writes the live version.** Payload's admin sends the flag; a direct API call may not. A
   trainer could have changed or unpublished a live course. A server hook now forces a draft. M8 must keep this and its test.
3. **Drafts skip field validation.** Rules that matter must be in hooks or access rules, never only in a field's `validate`.
   We checked whether this let staff save a draft page into the other site: it does not.
4. **The multi-tenant plugin refuses everything to accounts without a site**, which is every learner. Its access wrapper is
   off for LMS collections, replaced by explicit rules, and the server sets the site of every document.
5. **Giving a trainer a site broke their whole admin** (error 500): the plugin's site selector reads the site list, which our
   rules refused to trainers. Only opening the real admin showed it. M8 needs a browser test per role.

## Usability for a non-developer

Checked by the agent in the admin, **not yet by a real non-developer**. The supervisor's timed test is still to do.

Good: French labels; blocks are inserted from a menu and shown as they are; modules are listed inside their course; refusals
say what to do next (« Repassez d'abord le cours en brouillon pour modifier son contenu. »).

To improve before trainers use it:

- **Two statuses side by side** (« Statut » and « Relecture ») are confusing. Replace the list with buttons: « Soumettre »,
  « Demander des modifications », « Valider et publier ».
- **Managers cannot pick a trainer or enroll a learner**: they may read their own account only (Task 3.3 rule). Only a super
  admin can. M8 needs a limited view of names for managers, which is a personal-data decision.
- **Publishing a course publishes all its lessons, unfinished ones included.** Add « Ne pas publier » on a lesson.
- **One review comment only**, replaced each time. AC-20 needs a dated thread, and an email at each step.
- Ordering is by number; drag and drop would be easier.

## Limits

| Limit | Handling |
|---|---|
| Markdown images and tables are not imported; the script reports them. | M8: import images; decide whether lessons need tables. |
| Payload marks its code block "experimental". | Upgrades need a check; our Markdown conversion for it is a few lines. |
| The code editor loads from `cdn.jsdelivr.net` in the admin. | M8: host it ourselves, or accept it for staff and trainers only. |
| Files are on the local disk. | Task 8.2: R2 private bucket and signed links. Not tested here. |
| A file is readable by anyone enrolled in its course, even before the lesson using it is published. | Task 8.2 decides. |
| No code colours on the learner page. | Small addition in M8. |

Not tested: many learners at once, phones, accessibility of the learner page, real course material (the PO supplied no
lesson, so a synthetic one was written).

## Estimates

For **one developer who knows this repository**, tests and corrections included; PO content, payment and visual design
excluded. These are judgements based on what was built, not measurements.

| Minimal LMS (M8) | Developer-days |
|---|---|
| Courses, modules, lessons, all blocks (figure and video included) | 4–5 |
| Enrollment, access duration, private files on R2 | 3–4 |
| Learner space: my courses, progress, resume | 4–6 |
| Trainer workflow: buttons, comment thread, emails, trainer accounts | 4–6 |
| Markdown import in the admin, scheduled export | 3–4 |
| Pilot course, trainer guide, corrections | 2–3 |
| **Total** | **20–28** |

| Enriched LMS (M10), on top | Developer-days |
|---|---|
| Quizzes and end-of-module evaluation (AC-11) | 6–9 |
| PDF certificates (AC-12) | 3–4 |
| Reviews and testimonials (AC-16) | 2–3 |
| Trainer space (AC-23) | 3–5 |
| Learning statistics | 3–4 |
| **Total** | **17–25** |

## Time spent against the 3-day cap

Less than one hour of elapsed time by an AI agent on 2026-12-28, part of it waiting for a laptop shared with other work. The
supervisor's review and manual test are not included. This is within the cap, but an agent's hour is **not** a developer's
day: do not derive the estimates above from it.

## Provisional choices to confirm (PO unavailable)

1. Review and publication apply to the whole course, not to each lesson.
2. Site managers approve and publish; editors do not.
3. A trainer may prepare a new version of a published course.
4. Whether lessons need tables, and one real lesson file to test the import.

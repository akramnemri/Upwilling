# Online courses (Tasks 8.1 to 8.5, AC-04, AC-13, AC-18 to AC-21)

The `lms` module holds the academy's online courses: « Formation en ligne » in the admin. A course is linked to a training
of the catalogue and contains modules, which contain lessons. Learners follow
them in « Mes formations ». Decisions: [ADR-033](../decisions/ADR-033-online-courses-structure.md) (courses),
[ADR-035](../decisions/ADR-035-course-access.md) (access), [ADR-038](../decisions/ADR-038-learner-space.md) (learner space),
[ADR-039](../decisions/ADR-039-trainer-workflow.md) (review), [ADR-041](../decisions/ADR-041-course-markdown.md) (Markdown).

Guide for trainers and the academy's managers, in French: [trainer.md](../guides/trainer.md). Change it with the screens it names.

## Write a course

1. « Cours » → « Créer »: a title, and the catalogue training (chosen by a manager). Save.
2. In « Modules du cours », add the modules. In each module, add the lessons.
3. New modules and lessons go last. To change the order, change « Ordre »: smallest first, decimals allowed (0.5 goes before 1, 1.5 between 1 and 2).
4. In a lesson, type « / » for a block: code, callout, image, link to a video (YouTube, Vimeo), file to download, or the
   disabled VLAB placeholder (ADR-015). Images and files come from « Fichiers de cours » (PNG, JPEG, WebP, PDF, ZIP; 8 MB).
5. « Aperçu » opens the last saved version of the lesson in a new tab.
6. A manager publishes **the course**: its modules and lessons go with it, except lessons marked « Ne pas publier ».

Changes to a published course stay in preparation until it is published again. « Publier le cours » is always available,
because the course's page does not know whether a lesson changed.

To go back to an older text, open « Versions » and choose « Restaurer comme brouillon ». The link « Republier » that
Payload shows next to the status of a changed module or lesson is refused: only the course is published.

## Who can do what

|                                           | Manager of the academy, super admin | Trainer                      | Everyone else |
| ----------------------------------------- | ----------------------------------- | ---------------------------- | ------------- |
| Read courses, modules, lessons, files     | all                                 | their own courses            | no            |
| Create and change them                    | yes                                 | their own courses, as drafts | no            |
| Publish, choose the training              | yes, once reviewed (below)          | no                           | no            |
| Delete                                    | yes, when empty                     | what never went online       | no            |
| Replace or delete a file, delete a course | yes                                 | no                           | no            |
| Assign the trainer                        | yes                                 | no                           | no            |
| Read and write review comments            | all                                 | their own courses            | no            |

« Everyone else » includes the academy's editors, the association's staff, public accounts and visitors.

### Add a trainer

« Utilisateurs » → « Créer »: address, name, a temporary password. The person receives an email to choose their own password. Made by an
academy manager, the account is always a trainer's. The academy is added to its sites by itself, also when a super admin gives the role
« Formateur » to an existing account; the level shown on that row gives a trainer no right on the site's pages. A member of the team who
is also a trainer is the exception: there the level counts, so a super admin adds the site.

**The address already has an account** (a learner, for instance): the creation is refused. A super admin opens that account and gives it the
role « Formateur »; a manager cannot.

Then choose the trainer in the course (« Formateur ou formatrice »), or let them create one: it is theirs.

## Review before publication

« Relecture », at the bottom of a course, shows the state, the next step and the comments. A lesson shows the comments about it.

| State (« Relecture »)   | Meaning                                     | The trainer can                     | The academy can                                               |
| ----------------------- | ------------------------------------------- | ----------------------------------- | ------------------------------------------------------------- |
| Brouillon               | In preparation, online or not               | change it, « Envoyer en relecture » | change it, send it to review in their place                   |
| À relire                | Submitted; frozen for the trainer           | « Reprendre la préparation »        | correct, « Publier le cours », « Demander des modifications » |
| Modifications demandées | The reason is in the comments and the email | change it, « Envoyer en relecture » | change it, send it to review in their place                   |
| Publié                  | What is online is what was reviewed         | change it: « Brouillon » again      | correct and publish directly, « Demander des modifications »  |

This state is not Payload's own status (« Brouillon », « Publié », « Modifié »), which says whether something waits to be published. A
course without a trainer is published without a review.

**Nothing incomplete is submitted or published.** `courseGaps` (`review/completeness.ts`) runs the fields' own validation on the latest
version of the course, its modules and its lessons, except those held back, and adds two rules: no empty module, no course without a module.
The submission, the publication and « À compléter avant la publication » in the panel (`GET /api/courses/<id>/gaps`) all use it. Only the
missing catalogue training does not hold up a submission: a trainer cannot choose it. Trainers only see the French version in the admin
(`filterAvailableLocales`): this is a guard against mistakes, not an access rule.

**What is published is what was reviewed.** If the trainer takes the course back after a manager opened it, the publication is refused
and the page has to be opened again. « Publier » from the list is refused for a submitted course: open it.

**Who is told:** every manager of the academy, when a trainer submits; the trainer, when changes are requested or the submission is
published. Comments alone send nothing. The first page of the admin lists the courses to review, or a trainer's own courses.

**History:** « Relecture » lists every step and comment, with its date and author. « Versions » keeps the last 50 texts of each course,
module and lesson, to compare or to restore as a draft; restoring never publishes.

In the code: `review/course-review.ts` (state, lock), `review/hooks.ts` (rules), `collections/course-reviews.ts`, `tasks/course-review-email.ts`,
`core/accounts/trainers.ts` (accounts). A script that publishes acts as the system, without a review. A manager's request sends the
`reviewRound` it read.

Personal data: the comments, and the account of their author (never copied: a deleted account leaves the text without a name). Read by the
academy's managers and the course's trainer, deleted with the course. Purpose: prepare the course.

## Who follows a course

**Open it:** « Réglages du site » → « Interrupteurs » → « Cours en ligne ouverts aux apprenants », off by default. Off: nobody is
invited and no learner reads anything. Accesses already open come back when it is on again.

**Add somebody** (managers): « Accès aux cours » → « Créer »: an email address, a course, a start (empty: now) and an end (empty:
none). The person receives a personal link, opens it, logs in or creates an account **with that address**, comes back to the link by itself and confirms.

| State              | Meaning                                                                                | Next                     |
| ------------------ | -------------------------------------------------------------------------------------- | ------------------------ |
| Invitation envoyée | The link was sent. It works once, for 30 days; « Envoyer un nouveau lien » replaces it | open, over, withdrawn    |
| Accès ouvert       | Tied to an account; the dates still decide                                             | over, withdrawn          |
| Terminé            | The end has passed. A later end opens it again                                         | open, invited, withdrawn |
| Accès retiré       | Final. Add the person again to give it back                                            | none                     |

One open access per account and course: a second link says so, and is kept for later.

**Company orders:** once paid, each participant is invited to every published course of the training, until 12 months after the end
of the session. When the order becomes « À rembourser », these accesses are withdrawn, opened or not. Not covered: a course
published after the payment, a payment received while the switch is off, a refund made in Stripe alone. Do these by hand.

**What a learner reads:** the published lessons of a published course, and the files those lessons show. `followedCourseIds`
(`services/course-access.ts`) decides alone, at every request, for the pages, the downloads and Payload's API.

| Address, on the academy's site only |                                          |
| ----------------------------------- | ---------------------------------------- |
| `/compte/cours`                     | « Mes formations »                       |
| `/compte/cours/<id>`                | A course. 404 without access             |
| `/compte/cours/lecon/<id>`          | A lesson. 404 without access             |
| `/compte/cours/lien?token=…`        | A personal link: kept in a cookie        |
| `/compte/cours/acces`               | Opens the access of the link kept        |
| `/compte/cours/fichier/<id>`        | A file. 404 without access, never cached |

## The learner's space

« Mon compte » → « Mes formations » (shown while the switch is on) lists every course the account opened: en cours, à venir,
terminée, indisponible, accès terminé. A course page has the progress, « Reprendre », the lessons in order and « Documents du
cours »: the files to download of its online lessons, once each. A lesson page has « Marquer comme terminée » and its undo, the lessons before and
after, and the outline. All of it works without JavaScript.

- **Progress** counts the lessons online now. Publishing a new lesson lowers the percentage of everybody; one marked as finished
  stays finished when it is changed, moved or renamed.
- **« Reprendre »** opens the lesson opened last or, when it is finished, the next one to do.
- An access given again finds the progress where it was, for 12 months.
- **The personal link** goes through the login and the sign-up in a cookie of 24 hours. Afterwards, or on another device, open it again.
- Managers and trainers see nobody's progress; managers see how far a course is followed (below).

### Personal data

| Data                                | Purpose                  | Kept                                                                                                           |
| ----------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Email address, course, dates, order | Know who may follow what | Never opened, or account deleted: erased 30 days after its end or withdrawal. Opened: no limit yet, for the PO |
| Account                             | Gives the access         | Emptied when the account is deleted                                                                            |
| Lessons opened and finished, dates  | Show and resume progress | 12 months after the last access to the course ended (worker, daily); at once with the account                  |
| Steps of an access already counted  | Count each step once     | 13 months; at once with the access or the progress, a day at most after the account. In the person's export     |

Read by the academy's managers, and by trainers for their own courses. The link is stored as a fingerprint; jobs and logs hold numbers
only. `exportEnrollments` and `anonymizeEnrollments` answer a person's request; for the progress, `exportLessonProgress` and `eraseLessonProgress`. An invitation without an end that
nobody opens is erased after 12 months. All periods: [retention.md](../analytics/retention.md).

## « Suivi des cours » (Task 9.1)

A screen in the admin (`/admin/suivi-cours`) for super admins and the academy's managers; a 404 for everyone else, trainers
included. For each course, over 13 months: accesses opened, then the share of people who opened a lesson, did a quarter, half, three
quarters, all of it, and where most of them stop. Why it says no more: [ADR-043](../decisions/ADR-043-learning-events-retention.md).

- Nothing is counted while « Mesure d'audience » is off, nor later for an access opened then.
- Under 10 people, only the course's name. Above, shares rounded to tens, from « 10 % ou moins » to « 90 % ou plus ».
- Somebody still studying counts as stopped where they are.
- A count that fails logs `analytics.record` and changes nothing for the learner.

Code: `learning/` (steps, report), `services/learning-events.ts` (writes), `services/learning-report.ts` (reads).

## Markdown (Task 8.5)

**Import a lesson:** in the lesson, right column, « Importer du Markdown ». The file is checked and every remark shown with its line;
« Remplacer le contenu » then saves a draft. Open to whoever may write that lesson: not to its trainer while the course is being reviewed. The forms, the limits and an example are in
the trainers' guide: [markdown-lecons.md](../guides/markdown-lecons.md).

**Download a course:** in a published course, right column, « Télécharger la version en ligne (ZIP) ». Managers only.

**Daily export:** the worker writes all the published courses to `COURSE_EXPORTS_DIR` (volume `course-exports`) when it starts, then every
24 hours, only if something changed. The last 30 are kept. Get them on the server with
`docker compose -f compose.<name>.yaml cp worker:/data/course-exports ./course-exports`. Without that variable outside local, nothing is
exported and the worker logs a warning.

| In the archive                 | Content                                                         |
| ------------------------------ | --------------------------------------------------------------- |
| `<course>/cours.md`            | Summary, contents, list of files, and what could not be written |
| `<course>/fichiers.json`       | The same list for programs: name, type, size, lessons           |
| `<course>/01-<module>/01-….md` | One lesson, ready to be imported again                          |

No images or PDFs, and nothing about a person. To bring a lesson back, put its files in the course, then import it.

| Code                                                      | Role                                                 |
| --------------------------------------------------------- | ---------------------------------------------------- |
| `markdown/format.ts`                                      | The Markdown form of each block, shared by both ways |
| `markdown/markdown-to-lesson.ts`, `lesson-to-markdown.ts` | The two conversions, without Payload                 |
| `services/import-lesson.ts`, `services/export-courses.ts` | Rights, saving, download, daily export               |
| `exports/storage.ts`                                      | Where exports are kept: the place for R2             |

## Limits

- Files are on the server's disk, in a folder of their own; production refuses uploads until the private bucket exists (ADR-029).
- Replacing a file as a manager shows at once in every lesson that uses it, online ones included.
- Deleting a file leaves « Image indisponible » or « Fichier indisponible » in the lesson, and that lesson cannot be saved
  until the block is removed or given another file.
- Texts are localized (ADR-014). Publish from the French version: the publication checks the language on screen.
- Videos are links, not players. To embed them later, two things are needed: the reader's consent before the provider is
  contacted, and the provider's player address in `frame-src` of the Content-Security-Policy
  (`apps/web/src/lib/http/content-security-policy.ts`), which otherwise blocks the frame.
- No tables, no code colours, no maximum on the number of modules or lessons.

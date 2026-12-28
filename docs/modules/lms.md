# Online courses (Task 8.1, AC-13)

The `lms` module holds the academy's online courses: « Formation en ligne » in the admin. A course is linked to a training
of the catalogue and contains modules, which contain lessons. **Nothing is on the public site yet.** Decisions:
[ADR-033](../decisions/ADR-033-online-courses-structure.md).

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

To go back to an older text, open « Versions » and choose « Restaurer en tant que brouillon ». The link « Republier » that
Payload shows next to the status of a changed module or lesson is refused: only the course is published.

## Who can do what

|                                               | Manager of the academy, super admin | Trainer                       | Everyone else |
| --------------------------------------------- | ----------------------------------- | ----------------------------- | ------------- |
| Read courses, modules, lessons, files         | all                                 | their own courses             | no            |
| Create and change them                        | yes                                 | their own courses, as drafts  | no            |
| Publish, choose the training                  | yes                                 | no                            | no            |
| Delete                                        | yes, when empty                     | what never went online        | no            |
| Replace or delete a file, delete a course     | yes                                 | no                            | no            |
| Assign the trainer                            | super admin only                    | no                            | no            |

« Everyone else » includes the academy's editors, the association's staff, public accounts and visitors.

**A trainer's account** needs the role « Formateur » **and** the academy in its list of sites; without the site it sees no
course. The level shown on that row gives a trainer no right on the site's pages.

## Where the next tasks plug in

| Task | Place |
|---|---|
| 8.2 enrollment, learner access | `access.ts` (a learner rule in `readCourse`, `readCoursePart`), `accessResultOverride` in `payload.config.ts`, files: a checked address passed to `LessonContent` as `hrefOf`. Learners must only get the live row, of a published course. A paid company order opens the course to its participants through the empty list of `applyOrderToCompanySeats([])` in `payload.config.ts` (Task 7.1) |
| 8.3 learner pages | `LessonContent`; lists sorted by `position`, then `id` |
| 8.4 review workflow | `updateCourse` and `trainersSaveDrafts`; assigning trainers by managers; review buttons and comments |
| 8.5 Markdown | the blocks in `lesson-editor.ts` (add their `jsx` converters); code languages are Markdown names |

## Limits

- Files are on the server's disk, in a folder of their own; production refuses uploads until the private bucket exists (ADR-029).
- Replacing a file as a manager shows at once in every lesson that uses it, online ones included.
- Deleting a file leaves « Image indisponible » or « Fichier indisponible » in the lesson, and that lesson cannot be saved
  until the block is removed or given another file.
- Texts are localized (ADR-014). Publish from the French version: the publication checks the language on screen.
- A manager sees the number of the trainer's account, not the name: only super admins read accounts.
- Videos are links, not players. To embed them later, two things are needed: the reader's consent before the provider is
  contacted, and the provider's player address in `frame-src` of the Content-Security-Policy
  (`apps/web/src/lib/http/content-security-policy.ts`), which otherwise blocks the frame.
- No tables, no code colours, no maximum on the number of modules or lessons.

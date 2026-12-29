# ADR-041 — Markdown of the online courses: standard files, checked before they replace a lesson

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 8.5, ADR-008, ADR-009, ADR-033, `docs/phase0/essai-5.md`
- Checked against Payload 3.94.2, mdast-util-from-markdown 2.0.2, mdast-util-to-markdown 2.2.4 and fflate 0.8.4 (installed source)

## Context

ADR-009 promises that content can leave this application. Trainers also write outside it. A lesson exported then imported must be
the same, nothing may be lost silently, and each remark must name a line of the file.

## Decision

1. **Standard CommonMark, no syntax of our own.** Our blocks use forms that other tools show properly: GitHub's `> [!NOTE]` for a
   callout, `title="main.c"` after a fence, a link's title for « Vidéo » and « Nouvel onglet ». Table: `markdown/format.ts`.
2. **The mdast parser and writer, not Payload's converter.** Payload's reads with regular expressions: it gives no line, reports nothing
   it drops, and loses « new tab » on links. The mdast packages follow CommonMark, know the lines and escape correctly. They were
   already installed, as dependencies of Payload's editor. Tested on every block and on 1,500 generated texts.
3. **Refuse, or adapt and say so.** HTML and unsafe links refuse the whole file, with every reason at once. Everything else is kept in
   the nearest form and listed with its line. The file is checked first; a second click replaces the lesson.
4. **An ordinary save.** The import updates the lesson with the person's own rights, as a draft: the access rules, the hooks and the
   versions of the lessons apply, including those added later. It waits when somebody else has the lesson open.
5. **Files are matched by name, never fetched.** An address in the file is never opened by the server. A missing file leaves its block
   without a file: it can be saved, not published.
6. **Limits on the text before parsing:** 100 KB, 20 levels, 2,000 list items, and a ceiling on the signs of one paragraph. The parser's
   work grows with the square of the last two; without a ceiling a small file held the server for minutes.
7. **Exports hold what is online, and nobody.** The type `PublishedCourse` lists all they may contain: no trainer, learner or account.
8. **The worker exports every day, if something changed**, one ZIP for all the courses, and keeps the last 30. A fingerprint in the name
   tells whether anything changed, so thirty quiet days do not push out the older texts.
9. **A folder first.** `ExportStorage` has three operations. Today a volume that only the worker mounts. The existing `R2_*`
   variables name the **public** bucket and are not used: exports are paid content.

## Alternatives

- **Directives (`:::note`) or MDX for the blocks:** clearer to parse, but unreadable or broken in other tools.
- **Import what is possible and skip the rest:** the spike did; the author learns too late what is missing.
- **Copy the images and PDFs in each export:** complete, but thirty copies of the same files. They are listed, with the lessons using them.

## Consequences

- Three direct dependencies already in the lockfile: `mdast-util-from-markdown`, `mdast-util-to-markdown`, `fflate` (ZIP; used by pdfkit).
- A new block of the lessons needs its Markdown form; until then the export says that it does not know it.
- Not kept, because Markdown or the reader has no place for them: empty paragraphs, a line break in a level 3 heading (reported), and the
  internal name of a block.
- A folder on the same server protects against a mistake, not against losing the server. The database backups (ADR-026) do that, for the
  texts. The course files themselves are in neither.
- French only: English is declared but not used (ADR-014).

## Provisional choices, for the PO

Managers alone download a course; trainers import only. 30 exports kept. Images and PDFs listed, not copied. No tables in lessons.

## Revisit when

The private R2 bucket exists: write the same three operations for it, and decide on copying the course files there; the PO wants tables.

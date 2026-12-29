# ADR-039 — Trainer workflow: a course is frozen while it is reviewed, and published as reviewed

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 8.4 (AC-18 to AC-21), ADR-006, ADR-033, `docs/ai/01_ARCHITECTURE.md` §8 and §12
- Checked against Payload 3.94.2 and its multi-tenant plugin (installed source)

## Context

Since Task 8.1, a trainer writes drafts of their own courses and cannot publish. Missing: telling the academy that a course is
ready, talking about it, being sure that what goes online is what was read, and opening a trainer's account without a super admin.

## Decision

1. **One list of dated lines**, `course-reviews`: comments, and steps (submitted, resumed, changes requested, published). Lines are
   added, never changed. **The state follows from the last step.** It is not a field of the course: Payload keeps such a field in
   each version, so restoring an old text would bring back an old state.
2. **A submitted course is frozen for its trainer**: course, modules, lessons. « Reprendre la préparation » gives it back at once.
   The academy may correct while it reads. Uploading a file stays possible: a file shows only through a lesson.
3. **What a trainer changes goes online only after a submission.** Their first change to a published course makes it « Brouillon »
   again; the version online does not move. The academy publishes its own corrections directly.
4. **The publication names the submission that was on the screen.** Taken back, changed and sent again in the meantime: refused,
   « Ouvrez-le de nouveau ». « Publier » from the list names none, and is refused for a submitted course.
5. **A lock on the course** comes before every trainer's change, step and publication, which then read the last step again.
6. **Steps go through the collection's own API**: one path for the buttons and for direct calls, under the same rules. Author, side
   and date are written by the server. « Publié » is written by the publication only.
7. **The academy's managers create trainers' accounts.** Role and site are set by the server whatever was sent, so the site cannot be
   forgotten; the same holds when a super admin gives the role. For a member of the team, that site would open the academy's
   pages: the save is refused, and a super admin chooses. Managers also read trainers' accounts (name, address), which lets them
   assign courses, but they change nothing in them. This replaces two choices of ADR-006 and ADR-033.
8. **Emails are queued with the step**, in the same transaction, one job per person: to each manager when a trainer submits (super
   admins if there is no manager), to the trainer when changes are requested or a submission is published. One that is out of date
   when it leaves is dropped.
9. **Restoring an old version never publishes**, for managers too.

## Alternatives

- **Let the trainer edit after submitting, and cancel the submission:** no button to learn, but a reader could be halfway through a
  text that has just changed, and one stray save would remove the course from the list.
- **Publish the version as submitted, whatever came after:** Payload publishes the latest draft; keeping a copy of each module and
  lesson per submission would double the versions.
- **An invitation by link for trainers:** nobody would type a password for them, but it is a second sign-up to maintain. The email
  sends them to « Mot de passe oublié » instead.

## Consequences

- A course that its trainer never submitted cannot be published by surprise. If they are away, a manager sends it to review in their
  place, or removes them from the course.
- Creating an account with an address already in use fails: a manager then learns that an account exists. A super admin gives the role.
- When a course changes hands, its new trainer reads the earlier comments; the former one no longer does.
- In production, Cloudflare Access protects the admin: each new trainer's address must be allowed there too.

## Provisional choices, for the PO

Freeze while reviewing; every manager gets the email; comments alone send none; the reason is in the email; managers may delete a
comment; managers see the names and addresses of trainers; comments are kept as long as the course.

## Revisit when

Trainers ask to keep working during a review; the academy has enough managers for one to be in charge of each course.

# ADR-035 — Access to the online courses: an address, a personal link, one decision

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 8.2 (AC-03, AC-13), ADR-029, ADR-032, ADR-033, `docs/ai/01_ARCHITECTURE.md` §8
- Checked against Payload 3.94.2 and its multi-tenant plugin (installed source)

## Context

Somebody must be able to follow a course from one date to another, because a manager added them or because their company paid. A
company order holds names and email addresses, not accounts, and managers may not read the list of accounts.

## Decision

1. **An access is made for an email address, then tied to an account.** `enrollments` holds the address, the course, the dates,
   the origin and the state. Orders and managers use the same path, so no manager has to look for an account or learns whether
   one exists.
2. **A personal link proves the address.** 32 random bytes, stored as a SHA-256 fingerprint, valid 30 days and once. The worker
   makes it when it sends the email, so neither the job nor the database ever holds it. **The account must also use that same,
   confirmed address**: a forwarded link opens nothing. A button opens the access, not the visit: mail scanners follow links.
3. **One function decides**, `followedCourseIds`: the switch, an active access, start included, end excluded, a published course. The
   read rules of courses, modules, lessons and files all ask it, on top of the staff's rules. A page, a download and a call to the API
   therefore agree, and nothing is cached: an access that ends stops at once, even with the worker stopped.
4. **Drafts stay out twice.** Learners have no right on versions, and their rule asks for the published state, which also defeats
   `?draft=true`. **A file is readable only when a published lesson of the course shows it**: the numbers of files are easy to guess,
   and one may have been added for a lesson in preparation.
5. **Files pass through our own address** on the academy's site, checked at each download, like the official documents. No signed
   URL: it would work until it expires, even after a withdrawal. `web-upwilling` gets the folder read-only.
6. **The state follows from the facts.** People choose only « Accès retiré », which is final. Every change locks the row, then checks
   that it is still the one the person saw. One open access per account and course: a lock on the account, and a unique index.
7. **An order gives and takes back in its own transaction.** The catalogue calls the handler planned in Task 7.1; a hook on the orders
   withdraws when one leaves « confirmée ». The catalogue does not know the courses.
8. **Behind the switch « Cours en ligne », off by default.**

## Alternatives

- **Give the access to any account with the participant's address, without a link:** simpler, but an account may change its address
  without confirming the new one.
- **Any account may use the link:** kinder to people with two addresses, but a forwarded link would give the course away.
- **Signed URLs for files (ADR-008):** see 5. To weigh again with the private bucket.

## Consequences

- A person whose account uses another address must create a second one, or have a manager add that address.
- A download reads the published lessons of the courses followed, a few dozen at most.
- Participants now receive an email from the academy, which their company gave us: to mention in the privacy notice.
- A learner's account may also read these contents through Payload's API on the admin's host, under the same rule.

## Provisional choices, for the PO

12 months after the end of the session for an order; no end by default for a manager; a link of 30 days; managers only add learners;
trainers see the addresses of the learners of their courses; accesses once opened are kept without limit; nothing is sent to
people whose access ends or is withdrawn.

## Revisit when

The private bucket exists; courses are sold on their own; refunds are tracked on the site.

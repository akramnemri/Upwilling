# Module `forms` — public forms (Task 5.4, CB-07)

Contact form on both sites (`/contact`) and volunteer application on Career Boost only (`/benevolat`, 404 on the
academy). Company requests, on the academy only, are described in [requests.md](../requests.md) (Task 6.3). Code:
`apps/web/src/modules/forms`. Messages are stored in the `form-submissions` collection (« Messages reçus » in the admin).

## What happens when a form is sent

1. Validation on the server (Zod, French messages). Nothing else runs for an invalid form.
2. Site from the request host; the volunteer form does not exist on the academy.
3. Rate limit: 10 valid messages per hour, per visitor IP and per form (`RATE_LIMITS`, ADR-006). Behind the recette
   Funnel all visitors share one IP, and so one count.
4. Kill switch « Formulaires ouverts » in the site's settings, read from the database: off means off at once. The page
   itself shows the closed message from the second visit (cache, ADR-007).
5. Turnstile (ADR-006), actions `contact`, `volunteer` and `in-company-request`. A Cloudflare outage refuses the form.
6. In one transaction: the message, the notification job for the site's « Adresse de contact », and, if the site's
   « Mesure d'audience » switch is on, one [analytics event](analytics.md) without personal data (company requests are
   not counted yet). A failed event is logged and the message is still saved.

The same message from the same person on the same site within 24 hours is kept and notified once; the visitor sees the
usual confirmation. This relies on a keyed hash (`dedupeKey`) with a unique index, so it also holds for simultaneous
requests.

The notification email holds the message's number and the site's name only. If the site has no contact address, the
message is kept, nobody is notified and the web container logs a warning.

## Who can do what

| | Visitor, public account, trainer | Editor of the site | Manager of the site | Super admin |
|---|---|---|---|---|
| Read, change the status (Nouveau, En cours, Traité) | no | yes | yes | every site |
| Delete | no | no | yes | every site |
| Create, rewrite the content, move to the other site | no | no | no | no |

Company requests are the exception: managers and super admins only, with their own steps ([requests.md](../requests.md)).

## Personal data

Purposes and durations are **provisional: PO/legal to confirm**. This page describes what the code does; it is not a
compliance statement.

| Field | Form | Purpose |
|---|---|---|
| Name | both | Address the person in the reply |
| Email address | both | Reply; find the person's messages for a data request |
| Subject | contact | Sort requests |
| Message / motivation | both | Understand the request or the application |
| Phone (optional) | volunteer | Call back applicants who prefer it |
| Interests, availability | volunteer | Match the applicant with the association's needs |
| Visitor IP | both | Not stored with the message: hashed in the rate limits (deleted daily once expired), sent to Cloudflare for the anti-bot check |

- **Retention:** 12 months after reception, whatever the status: `SUBMISSION_RETENTION_MONTHS` in
  `modules/forms/definitions.ts`. The worker deletes older messages once a day. Database backups keep a deleted
  message until they expire themselves (`docs/runbooks/backup-restore.md`).
- **Data requests:** `exportSubmissions` and `anonymizeSubmissions` (`modules/forms/server.ts`) work on one address and
  one site, as each site is a separate data controller. No admin screen calls them yet; until then a manager can
  delete a message in the admin. Anonymising empties name, email, phone, subject, message and the duplicate hash.
- **Logs** never hold the content: a storage failure logs the error's name and code only, because a failed SQL insert
  quotes its values.
- **Privacy notice** under the forms: placeholder text, marked as such on the page.

## Provisional choices, for the PO

- CV upload is not included (decision pending; it needs the private bucket, ADR-008).
- Volunteer interests and availability lists, page titles, confirmation and closed messages.
- Retention of 12 months for both forms; whether applications need another duration.
- Final privacy notice, and whether it must mention Cloudflare.
- One switch closes every form of a site.
- No confirmation email to the visitor: it would let anyone send email to a third party through the site.

## Not done here

- The site navigation does not link to these pages yet (navigation: Task 5.2). `/contact` and `/benevolat` take
  precedence over a CMS page with the same address.

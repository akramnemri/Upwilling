# Plan for Task 5.8: analytics (DA-01, DA-06)

Draft of 2026-12-28. Parts 5.8a and 5.8b-1 (everything but the report) are built: see the
[module page](../modules/analytics.md), which describes what the code does. Read first: [ADR-028](../decisions/ADR-028-analytics-own-counters.md),
[events](events.md), [CNIL self-assessment](cnil-self-assessment.md). Choices marked "default" are provisional.

## Goal

- See which public pages are read, without identifying anyone.
- Record memberships, donations, volunteer applications and contact messages as server events without personal data.
- Production measurement stays **off** until the PO signs the self-assessment.

## Proposed split

| Part | Content | Depends on |
|---|---|---|
| 5.8a | `analytics` module, `analytics_events` table, the switch, events for the two forms, daily deletion | 5.4 (merged) |
| 5.8b | Page counters, opposition button, report in the admin | 5.8a; privacy page (5.2) for the button's final place |
| 5.8c | Membership and donation events | 5.5 and 5.6 |

## Design

### Page counters

Two tables, each row being one number:

| Table | Key | Value |
|---|---|---|
| `analytics_page_views` | site, day (Europe/Paris), path | count |
| `analytics_referrers` | site, day (Europe/Paris), referrer domain | count |

They are kept apart on purpose: nobody can see which page a visitor from a given site opened.

`POST /mesure` receives a page view. It:

1. finds the site from the request host, never from the browser's message;
2. accepts only a small message from the same site, with a path and a referrer, and ignores everything else;
3. removes query and hash from the path, keeps the referrer's domain only, and drops the site's own domain;
4. ignores excluded paths and replaces a person's page by its pattern ([events](events.md));
5. counts only pages that exist on that site, so invented addresses cannot fill the table;
6. keeps a referrer only when it is a public host name, and at most 200 different ones per site and day; the rest is
   counted under "other";
7. adds one with a single `INSERT … ON CONFLICT DO UPDATE`, and always answers 204.

It never reads the IP address or cookies for this purpose. It reads the user agent only to leave out obvious robots, and
never stores or logs it (decided 2026-12-28; the draft said it was not read). The general request log of the
servers is a separate subject, for the privacy file.

A small client component sends the view when a page is shown and at each navigation inside the site. It uses no
cookie, reads local storage only for the refusal below, and never delays the page.

**Known limit:** no limit per visitor, because that would need an identifier. Someone can inflate a number, up to a limit
per site and minute; reaching it also hides real views for that minute. The figures are indicative and show trends.

### Report

A page in the admin, for the managers of each site, with their own site only: views per page and per referrer domain,
by month. Numbers are **rounded to the nearest ten**, with "fewer than 10" below that, on screen and in any export. The raw
tables are not shown in the admin.

### Module boundary

New module `apps/web/src/modules/analytics`:

| Part | Role |
|---|---|
| `definitions.ts` | Event names and allowed properties, typed, copied from [events.md](events.md) |
| `index.ts` | Public: the page view component and the opposition button |
| `server.ts` | Public: `recordEvent(req, event)`, the page view handler, the report's figures, the deletion step |
| `payload.ts` | The `analytics-events` collection |

Other modules call `recordEvent` only.

`analytics_events` holds `occurred_at` (day), `tenant`, `event_name`, `properties`. Append-only: nobody creates, edits
or deletes through the admin; the site's managers read their own site only. It gets a tenant isolation test and a
migration.

### Where server events are sent from

| Event | Place |
|---|---|
| Volunteer application, contact message | `forms` `storeSubmission`, inside its transaction |
| Membership or donation checkout started | The server action, after Stripe has answered |
| Membership activated, donation received | The worker job that processes the webhook, in the same transaction as the change |

Using the same transaction means a repeated webhook cannot count twice, and no identifier is needed to remove
duplicates. The write runs in a savepoint: if the event fails, a warning is logged and the membership, donation or
message is still saved.

### Switch

- New « Interrupteurs » entry « Mesure d'audience » for each site.
- Existing switches count as "on" when a value is missing. **This one must do the opposite**: off by default, and off if
  the settings cannot be read.
- Off removes the component from pages, and the handler drops anything still arriving from pages already open.
- It also stops server events: nothing at all is recorded until a site turns it on (decided 2026-12-28; the draft said
  the opposite). Built in 5.8a.

### Deletion after 13 months (default)

One more step in the worker's daily maintenance, for the three tables.

## Tests

- **Unit:** allowed properties; unknown ones removed; address cleaning (query, hash, tokens, person pages, account
  pages); referrer reduced to its domain; rounding; switch off by default.
- **Integration:** tenant isolation; append-only access; unknown page ignored; many simultaneous views give the exact
  count; referrer limit; one event after a repeated webhook; the message is saved when the event fails; deletion.
- **Privacy:** no stored row or log line of the handler contains an IP address, user agent, query string or visitor
  value.
- **End to end:** nothing is sent when the switch is off or after opposition; pages work when the handler fails.

## Manual test

1. Turn the switch on, visit three pages with two browsers: the raw counts match, and the report shows them rounded.
2. Visit a page with `?utm_source=test&email=test@example.test`: neither is stored.
3. Click the opposition button and visit again: nothing is added. Turn the switch off: same result.
4. Send a volunteer application, then (5.8c) complete a test membership and a test donation: one event each in the
   admin, with no personal data.
5. As a manager of one site, try to read the other site's figures: refused.

## Human-only steps

- PO: name the data analyst, validate the event list, sign the self-assessment, approve the privacy text and duration.
- Supervisor: turn the switch on in production, only after the PO's signature.

## Files that will change

| Files | Why |
|---|---|
| `apps/web/src/modules/analytics/**` (new), `apps/web/src/app/(frontend)/mesure/**` (new) | Module and handler |
| `apps/web/src/app/(frontend)/layout.tsx` | Page view component |
| `apps/web/src/payload.config.ts`, `apps/web/src/migrations/**`, `payload-types.ts` | Tables, report page |
| `apps/web/src/modules/core/features/definitions.ts`, `collections/site-settings.ts` | Switch, off by default |
| `apps/web/src/modules/forms/services/submissions.ts`; later the membership and donation services | Calls to `recordEvent` |
| `apps/web/src/jobs/worker.ts`, `apps/web/src/jobs/maintenance.ts` | Deletion step |
| Comments naming Umami in `infra/server/compose.*.yaml`, `.env.backup.example`, `resolve-host.test.ts` | Clean-up |

No new container, dependency, environment variable, address or secret.

## Open questions

| Question | Provisional default (free and simple) | Who |
|---|---|---|
| Are page views enough? | Yes | PO |
| How long is data kept? | 13 months | PO |
| Who sees the numbers? | The managers of each site, for their site | PO |
| Are robots a problem? | Accept them, and look at the numbers after a month | Supervisor |

# ADR-028 — Analytics: our own daily page counters instead of Umami

- Status: Accepted (supervisor, 2026-12-28: "go with your recommendation, drop Umami"). The PO still validates the CNIL
  self-assessment before any measurement in production.
- Date: 2026-12-28
- Supersedes: ADR-010 for audience measurement. Its server-side domain events and its Metabase plan (M9) stay, with one
  change: no pseudonymous subject hash for now.
- Source: Umami v3.5.1 documentation and code, and the CNIL pages listed in
  [the self-assessment](../analytics/cnil-self-assessment.md), read 2026-12-28.

## Context

ADR-010 assumed that Umami could be **configured** to meet the CNIL's conditions for measuring without consent. The
study for Task 5.8 shows that settings alone cannot do it: Umami shows a profile and history for each visitor, uses the full IP
address in memory, stores the full referrer, keeps data indefinitely, and we found no rounding option in its reports.

Making it fit would need a relay in our application that removes most of the data, and a job deleting rows in Umami's
own tables. Only page views would remain, for one more container, database and image to run and update on a small server.

## Decision

- **We count page views ourselves**, in the app database: one number per site, page and day. A second, separate count
  per site, referrer domain and day. No row per visit, no time, no visitor, no identifier.
- The `analytics` module owns it. The other modules and the visitor's browser never talk to another product.
- Reports show numbers **rounded to the nearest ten**, and "fewer than 10" below that.
- No unique visitors, visits, duration, device or country.
- Off by default on each site. In production it stays off until the PO signs the self-assessment.
- Business events stay in the append-only `analytics_events` table, with whitelisted properties and **no subject hash**:
  a hash linked to a person is still personal data, and no launch question needs it. Reconsidered at Task 7.5: still none
  ([ADR-040](ADR-040-purchase-funnel.md)).

## Alternatives

- **Umami behind a relay:** same information as our counters, with much more to run and maintain.
- **Umami as delivered:** needs a consent banner.
- **Matomo:** not assessed; heavier (PHP and MariaDB). The option to study first if visitor statistics are wanted.

## Consequences

- No `umami` container, database, image, `stats.*` address or secrets. About 256 MB of planned memory is not needed.
- We write and maintain a small report page in the admin. It is simpler than Umami's.
- Robots that run scripts are counted, and anyone can inflate a number by calling the address many times: the figures
  show trends, not exact audiences.
- Nothing had been built with Umami, so nothing is migrated.

## Revisit when

The PO wants visitor statistics (consent banner, or Matomo behind the same module), or the volume of page views makes
one database write per view a measurable load.

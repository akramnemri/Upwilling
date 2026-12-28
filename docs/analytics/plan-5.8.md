# Plan for Task 5.8: analytics (DA-01, DA-06)

Draft of 2026-12-28. No code exists yet. Read first: [ADR-010](../decisions/ADR-010-analytics-umami.md),
[events](events.md), [CNIL self-assessment](cnil-self-assessment.md). Choices marked "default" are provisional.

## Goal

- See which public pages are read, on recette, without identifying anyone.
- Record memberships, donations, volunteer applications and contact messages as server events without personal data.
- Production measurement stays **off** until the PO signs the self-assessment.

## Proposed split

One PR for all of this would be too large.

| Part | Content | Depends on |
|---|---|---|
| 5.8a | `analytics` module, `analytics_events` table, events for the two forms, daily deletion | 5.4 (merged) |
| 5.8b | Umami container, relay, switch, opposition button, deletion in Umami | 5.8a; privacy page (5.2) for the button's final place |
| 5.8c | Membership and donation events | 5.5 and 5.6 |

## Umami facts (checked 2026-12-28)

| Fact | Source |
|---|---|
| Latest release: **v3.5.1**, 2 December 2026 | [GitHub releases](https://github.com/umami-software/umami/releases) |
| Image `ghcr.io/umami-software/umami:3.5.1` (no `v` in the tag), amd64 and arm64, index digest `sha256:3a7d6bc4a873db874c0674fd38cddb2507d416dc7beccacd19e2d196d02222a0` | GitHub container registry |
| Compressed size of the amd64 image: about 319 MB (sum of the layers in its manifest) | GitHub container registry |
| Memory use: **no published figure found** | [Installation](https://docs.umami.is/docs/install), README |
| PostgreSQL 12.14 or later; no maximum stated, so test with our version 18 | [Installation](https://docs.umami.is/docs/install) |
| `APP_SECRET` is required since v3.5.0 | [Environment variables](https://docs.umami.is/docs/environment-variables) |
| The container migrates its own database when it starts | [`start-docker.sh`](https://github.com/umami-software/umami/blob/v3.5.1/scripts/start-docker.sh) |
| `POST /api/send` needs no login, only a user agent | [Sending stats](https://docs.umami.is/docs/api/sending-stats) |
| Data is kept indefinitely when self-hosted | [FAQ](https://docs.umami.is/docs/faq) |

v3.4.1 and v3.5.1 both contain security fixes: read the releases again on the day of the build, pin the newest stable
version by digest, and record it in [ADR-018](../decisions/ADR-018-pinned-versions.md).

## Design

### Container and database

- One `umami` container in each stack (`compose.recette.yaml`, `compose.production.yaml`), never shared between them.
  Same hardening as the others: no published port, restart policy, healthcheck on `/api/heartbeat`, log rotation, a
  read-only file system if the image accepts it (to test).
- Database `umami` in the stack's existing PostgreSQL, owned by its own role `umami` with its own password, without
  access to `app`. `db-setup` creates both. Umami's first migration asks for the `pgcrypto` extension: check that the
  role can create it.
- Variables: `DATABASE_URL`, `APP_SECRET`, `DISABLE_TELEMETRY=1`, `DISABLE_UPDATES=1`, `PRIVATE_MODE=1`,
  `SALT_ROTATION=day`. MCP and client salts stay off, which is their default.
- **Memory limit: 256 MB in both environments, an assumption to measure.** The figure comes from the
  [architecture](../ai/01_ARCHITECTURE.md), not from Umami. Its rule for recette (about 60 %) would give roughly
  154 MB, which looks too risky to start with. Measure at start, during migration, at rest and with a report open;
  then set the limit and record it.
- Add `umami` to `BACKUP_DATABASES`. One restore is tested.

### Script and relay

Both sites use the same first-party paths, handled by the application:

- `GET /mesure/script.js` returns Umami's script, fetched over the private network and cached.
- `POST /mesure/api/send` is a **relay**, not a plain proxy. Umami has no setting for all of this, so a Caddy proxy or
  a Next.js rewrite is not enough.

The relay:

1. finds the site from the request host, and the Umami website ID from that site's settings, never from the browser;
2. accepts only a page view from the same site, with a small body; refuses `identify`, named events, `id`, `data`, `ip`;
3. keeps the path without query and hash, and the referrer's domain only; ignores excluded paths and replaces a
   person's page by its pattern ([events](events.md));
4. sends Umami a fixed local IP address and a fixed user agent, the same for everyone. The visitor's own address,
   user agent and cookies are never forwarded or logged;
5. always answers 204, without Umami's session token. A short timeout means a slow Umami never slows a page.

The script tag uses `data-host-url="/mesure"`, `data-exclude-search`, `data-exclude-hash` and `data-before-send`.
**Recette is behind basic auth, and the script sends no credentials by default**, so its requests would be refused:
set `data-fetch-credentials="same-origin"` there.

With one user agent for everyone, Umami's own robot filter no longer works. Default: accept it, since many robots do
not run scripts, and look at the numbers after a month.

### Module boundary

New module `apps/web/src/modules/analytics`:

| Part | Role |
|---|---|
| `definitions.ts` | Names and allowed properties, typed, copied from [events.md](events.md) |
| `index.ts` | Public: the script component and the opposition button |
| `server.ts` | Public: `recordEvent(req, event)`, relay handler, deletion steps |
| `payload.ts` | The `analytics-events` collection |

Other modules call `recordEvent` only. They never see Umami's name, types or address, so replacing Umami changes this
module and the infrastructure, nothing else.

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
message is still saved. Events are never sent to Umami.

### Switch

- New « Interrupteurs » entry « Mesure d'audience » for each site, plus the Umami website ID in the settings.
- Existing switches count as "on" when a value is missing. **This one must do the opposite**: off by default, off if
  the settings cannot be read, off without a website ID.
- Off removes the script from pages, and the relay drops anything still arriving from pages already open.
- Default: it does not stop server events, which are part of our own records. They have no switch.
- In an emergency, stopping the `umami` container is safe: pages do not depend on it.

### Deletion after 13 months (default)

- `analytics_events`: one more step in the worker's daily maintenance.
- Umami: no built-in retention. A daily step deletes old rows through a role that can only read dates and delete.
  The tables are Umami's own and may change: a test runs the deletion against the pinned version, and must be rerun at
  each upgrade.

## Tests

- **Unit:** allowed properties; unknown ones removed; address cleaning (query, hash, tokens, person pages, account
  pages); referrer reduced to its domain; switch off by default.
- **Integration:** tenant isolation; append-only access; one event after a repeated webhook; the message is saved when
  the event fails; both deletion steps.
- **Relay:** the outgoing request contains no visitor IP, user agent, cookie, language, screen or title; forged fields
  refused; Umami down or slow gives 204.
- **End to end:** the script is absent when the switch is off and after opposition; pages work when Umami is stopped.
- **Umami upgrade check:** two different browsers must appear as one artificial visitor.

## Manual test (recette)

1. Turn the switch on, visit three pages with two browsers, and see the page views in Umami.
2. Open Umami's Sessions screen: one artificial visitor, no country, no real device.
3. Visit a page with `?utm_source=test&email=test@example.test`: neither appears in Umami.
4. Click the opposition button, visit again: nothing is added. Turn the switch off: same result.
5. Send a volunteer application, then complete a test membership and a test donation: one event each in the admin,
   with no personal data.
6. Stop the `umami` container: the site still works.

## Human-only steps

- PO: name the data analyst, validate the event list, sign the self-assessment, approve the privacy text and duration.
- Supervisor: generate and enter `UMAMI_DB_PASSWORD` and `APP_SECRET` on each server; first login to Umami, change the
  default password, create one website per site, copy its ID into the settings.
- Supervisor, at launch: DNS for `stats.upwilling.fr` and Cloudflare Access in front of it, before the first login.
- Supervisor: turn the switch on in production, only after the PO's signature.

## Files that will change

| Files | Why |
|---|---|
| `apps/web/src/modules/analytics/**` (new), `apps/web/src/app/(frontend)/mesure/**` (new) | Module, script and relay |
| `apps/web/src/app/(frontend)/layout.tsx` | Script tag |
| `apps/web/src/payload.config.ts`, `apps/web/src/migrations/**`, `payload-types.ts` | Table and settings |
| `apps/web/src/modules/core/features/definitions.ts`, `collections/site-settings.ts` | Switch (off by default), website ID |
| `apps/web/src/modules/forms/services/submissions.ts`; later the membership and donation services | Calls to `recordEvent` |
| `apps/web/src/jobs/worker.ts` | Deletion steps |
| `apps/web/src/lib/env.ts` | Umami's internal address |
| `infra/server/compose.{base,recette,production}.yaml`, `Caddyfile`, `.env.*.example`, `infra/local/compose.yaml` | Container, database, statistics host |
| `infra/server/test/smoke-stacks.sh`, backup settings, `docs/runbooks/*` | Checks and procedures |
| `docs/integrations/umami.md` (new), `docs/tech-stack.md`, ADR-010, ADR-018 | Verified requirements and decisions |

## Differences with ADR-010, to settle before code

| ADR-010 or the architecture says | This plan proposes | Why |
|---|---|---|
| Umami is "configured to meet" the CNIL criteria | Settings are not enough: a relay and a deletion job are needed | See the self-assessment |
| The script is served through a "proxied path" | A relay in the application that removes data | A plain proxy forwards the IP address, user agent and full referrer |
| Events carry a "pseudonymous subject hash" | No hash in Task 5.8. Decide at Task 7.5 whether the academy needs one | A hash linked to a person is personal data, and no launch question needs it |
| (Not mentioned) | No unique visitors | Follows from "page views only" |

If the supervisor agrees, a short ADR amends ADR-010 at the start of 5.8a.

## Open questions

| Question | Provisional default (free and simple) | Who |
|---|---|---|
| Is "page views only" enough? | Yes | PO |
| Are low page counts anonymous enough without rounding? | Measurement stays off in production until answered | PO |
| Is Umami still worth a container for page views only? | Yes, keep ADR-010; own daily counters are the alternative | Supervisor |
| How long is data kept? | 13 months in both stores | PO |
| Who sees the numbers? | Supervisor and one named person per site. Umami accounts separate the two sites | PO |
| How is Umami opened on recette, which has only three public addresses? | On the server itself (loopback port), like Mailpit | Supervisor |
| Does the 256 MB limit hold on every server? | Measure before keeping it | Supervisor |
| Can the pinned Umami run on PostgreSQL 18? | Test in 5.8b; if not, stop and report | Developer |

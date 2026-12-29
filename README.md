# UpWilling web platform

One monorepo, one Next.js application (Payload CMS from Milestone 3) serving two sites:

- `upwilling.fr` — the academy (training center)
- `careerboost.upwilling.fr` — the association UpWilling Career Boost

Architecture and rules: [`docs/ai/01_ARCHITECTURE.md`](docs/ai/01_ARCHITECTURE.md).
Decisions: [`docs/decisions/`](docs/decisions/README.md). Current progress: [`docs/progress/STATUS.md`](docs/progress/STATUS.md).

## Prerequisites

| Tool    | Version                                  | Notes                                                                                                                          |
| ------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Node.js | 24 LTS, at least 24.22.1 (see `.nvmrc`)  | `pnpm install` refuses older versions and other majors (Payload's `engines`, ADR-018).                                         |
| pnpm    | 11.28.6                                  | Provided by Corepack from the `packageManager` field: run `corepack enable` once (needs an administrator terminal on Windows). |
| Git     | any recent                               | The repository uses LF line endings (`.gitattributes`).                                                                        |
| Docker  | Docker Desktop / Engine with Compose v2+ | Runs the local services in `infra/local/compose.yaml`: PostgreSQL (needed by Payload and the tests) and Mailpit.               |

## Setup

```bash
git clone https://github.com/akramnemri/Upwilling.git
cd Upwilling
corepack enable
pnpm install
cp .env.example apps/web/.env.local     # then set PAYLOAD_SECRET (the file says how to generate one)
docker compose -f infra/local/compose.yaml up -d
pnpm --filter @upwilling/web migrate     # creates the tables
pnpm --filter @upwilling/web seed        # synthetic administrator + one image (scripts/seed-data.ts)
pnpm --filter @upwilling/web sample-content add   # optional: presentable pages on both sites (docs/runbooks/sample-content.md)
pnpm dev
```

Log into <http://admin.localhost:3000/admin> with the seed accounts written in `apps/web/scripts/seed-data.ts`
(local only: the seed refuses any other `DEPLOY_ENV`): the administrator sees both sites; one editor per site sees only
its own (Task 3.2). The seed also publishes an `a-propos` page on each site: <http://upwilling.localhost:3000/a-propos>
and <http://careerboost.localhost:3000/a-propos> show different text. Uploaded files land in `apps/web/media/` until R2 exists
(ADR-008). The first visit of the admin compiles for up to a minute; later visits are fast.

**Emails (Task 3.4a).** Requests never send email; they queue a job, and the worker sends it (ADR-007, ADR-012).
Locally, add to `apps/web/.env.local`: `SMTP_HOST=127.0.0.1` and `EMAIL_FROM_ADDRESS=ne-pas-repondre@example.test`
(Mailpit from `infra/local/compose.yaml`), then:

```sh
pnpm --filter @upwilling/web worker        # bundles and runs the worker; Ctrl+C to stop
pnpm --filter @upwilling/web email:test    # queues a test email (add `careerboost` for the other site)
```

The email appears in Mailpit (<http://localhost:8025>) within about 10 seconds. With the worker stopped it waits in
the queue and leaves as soon as the worker starts. Without `SMTP_HOST`, the worker prints emails to its log instead.

The local PostgreSQL listens on `127.0.0.1:55432` and uses at most 256 MB. It does not restart by itself: stop it
with `docker compose -f infra/local/compose.yaml stop` when you are done. Public pages work without it; the admin,
`migrate`, `seed` and the integration tests need it.

### Changing the database schema (Payload)

Payload's automatic "push" is off, locally too: the schema only changes through committed migrations.

1. Change a collection or field.
2. `pnpm --filter @upwilling/web migrate:create <short-name>`: writes `apps/web/src/migrations/<date>_<name>.ts`.
   Read it, and write its assumptions at the top (03_GIT_TESTING_PIPELINE.md §10).
3. `pnpm --filter @upwilling/web migrate` applies it locally; `migrate:status` lists what ran.
4. `pnpm --filter @upwilling/web generate:types` (and `generate:importmap` after adding admin components): commit
   the regenerated files, never edit them by hand.

CI applies every migration to an empty database, then fails if the schema changed without a migration.

## Local hosts

The app serves one site per host name. `localhost` itself is **not** a known host and answers 404.

| URL                                 | Serves                                              |
| ----------------------------------- | --------------------------------------------------- |
| <http://upwilling.localhost:3000>   | Academy site (tenant `upwilling`)                   |
| <http://careerboost.localhost:3000> | Association site (tenant `careerboost`)             |
| <http://admin.localhost:3000>       | Admin host: redirects to Payload's admin (`/admin`) |
| <http://localhost:8025>             | Mailpit: emails captured locally                    |

Modern browsers resolve `*.localhost` to `127.0.0.1` by themselves. If yours does not, add to your hosts file
(`C:\Windows\System32\drivers\etc\hosts` on Windows, `/etc/hosts` elsewhere):

```text
127.0.0.1 upwilling.localhost careerboost.localhost admin.localhost
```

If a required environment variable is missing or invalid, the server prints the list and exits.

## Container roles

One image runs as several containers; `APP_ROLE` (and `SITE` for `web`) decides what each one answers.
Everything else gets a plain-text 404 from the proxy (rules: `apps/web/src/modules/core/routing/`).

| `APP_ROLE`            | Hosts served          | Paths                                                                         |
| --------------------- | --------------------- | ----------------------------------------------------------------------------- |
| `web` + `SITE=<site>` | that site's host only | pages; under `/api` only `/api/ready` (and `/api/dev/*` locally); no `/admin` |
| `cms`                 | admin and hooks hosts | admin host: everything; hooks host: `/api/webhooks/*` only                    |
| `worker`              | none (no HTTP)        | —                                                                             |
| unset (local only)    | every local host      | same path rules as above, per host                                            |

`/api/health` answers on any host in every role (Docker healthcheck). Outside `DEPLOY_ENV=local`, a missing
`APP_ROLE` stops the server at startup.

## Operations endpoints and logs

| Endpoint                  | Purpose                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`         | Liveness: always `{"status":"ok"}`, on any host (Docker healthcheck). Checks nothing else.                                  |
| `GET /api/ready`          | Readiness: configuration (and the database once it exists). `503` when not ready.                                           |
| `GET /api/dev/test-error` | Local only (`DEPLOY_ENV=local`): returns an error on purpose. `?kind=expected` for a handled one.                           |
| `/dev/test-error`         | Local only: a page that fails while rendering, to see the error page.                                                       |
| `/dev/tokens`             | Local and recette: preview of the design tokens of the current host's brand. Every `/dev/*` path answers 404 in production. |

Server logs are JSON lines on stdout. Every line of a request carries the same `requestId`, also returned to the
client in the `x-request-id` response header and shown on error responses. Passwords, tokens, cookies, emails and
similar values are replaced with `[REDACTED]`. Log through `getLogger()` / `getRequestLogger()`, never `console`.

## Commands (run from the repository root)

| Command                                         | What it does                                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                      | Starts the Next.js dev server for `apps/web`.                                                                            |
| `pnpm build`                                    | Production build of every package.                                                                                       |
| `pnpm typecheck`                                | TypeScript checks (generates Next.js route types first).                                                                 |
| `pnpm lint`                                     | ESLint with type-aware rules; in `apps/web` also the design-token rules and Stylelint.                                   |
| `pnpm test`                                     | Unit and integration tests (Vitest).                                                                                     |
| `pnpm e2e`                                      | Builds, then runs the end-to-end tests (Playwright).                                                                     |
| `pnpm format` / `pnpm format:check`             | Prettier write / check. `docs/` is never reformatted.                                                                    |
| `pnpm --filter @upwilling/design-system tokens` | Regenerates the design tokens and the Tailwind theme after editing `packages/design-system/tokens/` (commit the result). |

## Tests

| Kind        | Where                                                    | Run                                                   |
| ----------- | -------------------------------------------------------- | ----------------------------------------------------- |
| Unit        | `apps/web/src/**/*.test.ts`, `apps/web/tests/factories/` | `pnpm test`, or `pnpm test:unit` in `apps/web`        |
| Integration | `apps/web/tests/integration/`                            | `pnpm test`, or `pnpm test:integration` in `apps/web` |
| End-to-end  | `apps/web/tests/e2e/*.spec.ts`                           | `pnpm e2e` (builds first)                             |

Integration tests need the local PostgreSQL (`docker compose -f infra/local/compose.yaml up -d postgres`). They rebuild
the `app_test` database from the migrations on every run, so they never touch your `app` data.

End-to-end tests read site pages from the `app_test` database (Task 3.2): start the local PostgreSQL and run
`pnpm test` (or `pnpm --filter @upwilling/web seed` with `DATABASE_URL` pointing at `app_test`) before `pnpm e2e`.
If the image of the blocks page is missing, `pnpm test` kept its record without its file: empty `app_test`, migrate and seed
it again, as CI does (`.github/workflows/ci.yml`).

End-to-end tests run the **production build** with `next start` on port 3100 (`DEPLOY_ENV=local`), so they do not
clash with `pnpm dev` on 3000. They open the local hosts (`upwilling.localhost:3100`, …) in Chromium. Install the
browser once per machine (about 100 MB, stored outside the repository):

```bash
pnpm --filter @upwilling/web exec playwright install chromium --only-shell
```

Reading a failure:

- **Vitest** prints the failing test name, an expected/received diff and the source line.
- **Playwright** prints the failing step, the locator, expected/received and the source line. A screenshot and a
  trace of each failed test are kept: open the report with `pnpm --filter @upwilling/web exec playwright show-report`
  (the Trace tab replays every step with the page, network and console).
- Lines prefixed `[WebServer]` are the app's own error output. The `/dev/test-error` test prints one on purpose.

Test data is synthetic only: build people with `apps/web/tests/factories/` (emails on `example.test`). Never put
real names, emails or phone numbers in tests.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and on every push to `develop` and `main`:

- **`checks`**: frozen install, `format:check`, `typecheck`, `lint`, `test`, `build`, then `e2e`. When e2e fails,
  the Playwright report is attached to the run as the `playwright-report` artifact (kept 7 days).
- **`secret-scan`**: gitleaks scans the whole git history. A finding fails the job and the value is redacted
  in the log. If it is a real secret, it is already public: tell the supervisor so it is rotated first.

Both checks are required before merging (rulesets: [`docs/runbooks/github-repository-settings.md`](docs/runbooks/github-repository-settings.md)).
To run the secret scan locally (Docker):

```bash
docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.30.1 git /repo --redact --no-banner
```

## Layout

```text
apps/web/                 Next.js application (both sites, later the admin and the worker)
packages/config/          Shared tsconfig, ESLint and Prettier presets
packages/design-system/   Tokens, brand themes and components (Milestone 2)
docs/                     Architecture, decisions, progress, runbooks
```

## Rules that matter

- The repository is **public**: never commit secrets, `.env` files or real personal data. Copy `.env.example` instead.
- Never push to `main` or `develop` directly: one branch and one pull request per task (ADR-016).

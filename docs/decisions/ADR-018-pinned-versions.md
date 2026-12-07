# ADR-018 — Pinned toolchain and framework versions

- Status: Accepted (supervisor merged PR #1, 2026-10-18; lint tooling rows added in Task 0.2; CI tooling added in Task 0.6;
  styling rows added in Task 2.1b; component and accessibility testing rows added in Task 2.2a; Radix Tabs added in
  Task 2.2c; Storybook moved to 10.6.5 and its Vite rows added in Task 2.3a; Playwright image added in Task 2.3b; brand font files added in Task 2.4a;
  Payload installed at 3.93.0, Node moved to 24.22.3 and the Payload rows added in Task 3.1, 2026-11-25; Payload moved to 3.94.2 and Next.js to 16.4.6 in the `chore(deps)` upgrade, 2026-12-02)
- Date: 2026-10-18
- Verified on: 2026-10-18, from official sources only (no remembered versions)

## Context

`CLAUDE.md` forbids trusting remembered versions. Payload 3 constrains the Next.js and React versions it
supports, so Payload is the anchor: everything else is chosen to match what Payload officially supports
and what Payload itself builds and tests with.

Sources used:

- npm registry metadata (`npm view <pkg> version time peerDependencies engines`).
- Node.js: `https://nodejs.org/dist/index.json` and the release schedule
  `https://github.com/nodejs/Release/blob/main/schedule.json`.
- Payload repository at tag `v3.91.0`: root `package.json`, `.tool-versions`, `pnpm-workspace.yaml` (catalog),
  `templates/blank/package.json`, `.github/workflows/main.yml`.

## Decision

Versions are pinned **exactly** in `package.json` (no `^`), so the lockfile and every environment agree.
Upgrades are deliberate PRs (`chore(deps)`), never drive-by changes.

| Tool / package | Pinned | Latest seen | Why this version |
|---|---|---|---|
| Node.js | **24.x LTS** (24.22.3; `.nvmrc` = `24`, root `engines` `>=24.22.1 <25`, Docker `node:24.22.3-*`) | 26.13.1 (checked 2026-11-25) | Node 24 "Krypton" is LTS, supported until 2028-04-30. **Task 3.1:** Payload 3.93.0 declares `engines.node` `^22.23.4 || >=24.22.1`, and `engineStrict` makes pnpm enforce it, so 24.22.0 no longer installs. 24.22.3 is the latest 24 release (2026-11-10, a security release). Every developer machine needs ≥ 24.22.1. |
| pnpm | **11.28.6** (`packageManager` field) | 12.14.0 | Payload uses pnpm 11.9.0; its template declares `pnpm: ^9 \|\| ^10 \|\| ^11`. pnpm 12 is not in that range. |
| Turborepo (`turbo`) | **2.11.9** | 2.11.9 | Latest; requires Node `>=20`. |
| Payload (`payload`, `@payloadcms/next`, `@payloadcms/db-postgres`, `@payloadcms/richtext-lexical`, `@payloadcms/storage-s3`, `@payloadcms/translations`; since Task 3.2 `@payloadcms/plugin-multi-tenant` and its peer `@payloadcms/ui`; since Task 3.4a `@payloadcms/email-nodemailer`, which brings `nodemailer` 10.6.4 (range `^10.1.1`)) | **3.94.2** (all in lockstep; dependencies of `apps/web`) | 3.94.2 (2026-11-24; checked 2026-12-02) | Installed at 3.93.0 in Task 3.1 (supervisor's choice, 2026-11-25); moved to 3.94.2 on 2026-12-02 (`chore(deps)`, with Next 16.4.6). `@payloadcms/next@3.94.2` peers: Next `>=16.4.5 <17` (16.x branch), `graphql` `^16.8.1`. The multi-tenant plugin peers `payload` and `@payloadcms/ui` at exactly 3.94.2. 3.94.0 fixed the plugin's `GlobalViewRedirect` prop names (checked in the source at tag `v3.94.2`): the Task 3.2 workaround is removed (ADR-002). No schema change: `migrate:create --skip-empty` created nothing. `db-postgres` brings `pg` and `drizzle-orm`. `storage-s3` is the R2 adapter (R2 speaks S3). `translations` gives the French admin. `email-nodemailer` (Task 3.4a) is Payload's official SMTP adapter: Mailpit locally, Brevo's SMTP relay later (ADR-012). |
| GraphQL (`graphql`) | **16.15.0** | 17.1.0 | Required peer of `payload` and `@payloadcms/next` (`^16.8.1`), so not 17. Payload's GraphQL API itself is disabled (`graphQL.disable`, Task 3.1). |
| sharp | **0.35.5** (dependency of `apps/web`) | 0.35.5 (2026-09-27) | Image resizing and metadata for Payload uploads; Payload's template uses 0.35.4. Prebuilt binaries from optional platform packages: no install script needed (`pnpm ignored-builds` lists none). |
| Next.js | **16.4.6** | 16.4.6 (2026-11-09; 16.5 is a release candidate; checked 2026-12-02) | Required by `@payloadcms/next@3.94.x` (`>=16.4.5`). Payload's repository and blank template at tag `v3.94.2` use 16.4.6 with React 19.2.9. 16.4.1 and 16.4.5 are security releases (16.4.5: cache disclosure and response-injection fixes for self-hosted apps). Next 16.4 adds opt-in Cache Components (`cacheComponents`, default in Next 17); we do not enable them. Moved from 16.3.8 on 2026-12-02. |
| React / React DOM | **19.2.9** | 19.3.1 | Payload peer range `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`; Payload builds and tests with 19.2.6. 19.2.9 is the latest patch of that line. |
| TypeScript | **5.9.3** | 7.0.2 | Payload builds with 5.7.3 and its template ships 5.7.3. TypeScript 7 (new major) is not used by Payload yet; ESLint/typed-lint compatibility unverified. |
| Tailwind CSS (`tailwindcss`, `@tailwindcss/postcss`) | **4.3.3** (devDependencies of `apps/web`) | 4.3.5 (2026-11-06; re-checked 2026-11-09) | Latest v4 when this ADR was written (released 2026-07-16). Installed in Task 2.1b. 4.3.4 and 4.3.5 only fix bugs we do not hit; adopt them in a `chore(deps)` PR. |
| PostCSS (`postcss`) | **8.5.32** (devDependency of `apps/web`) | 8.5.32 (2026-10-26) | Tailwind's Next.js guide installs it next to `@tailwindcss/postcss` (`apps/web/postcss.config.mjs`). Task 2.1b. |
| Vitest | **4.1.12** | 5.0.5 (5.0.0 released 2026-09-03) | Payload's template uses Vitest 4 (4.0.18). Vitest 4.1.x is still patched (4.1.12 on 2026-10-15). Vitest 5 can be adopted later. |
| Playwright (`@playwright/test`) | **1.64.1** | 1.64.1 | Latest. Next.js peer accepts `^1.51.1`. |
| Storybook (`storybook`, `@storybook/nextjs-vite`, `@storybook/addon-a11y`, `@storybook/addon-docs`) | **10.6.5** (devDependencies of `packages/design-system`) | 10.6.7 (2026-11-10; checked 2026-11-18) | Task 2.3a. Latest release at least two weeks old (10.6.6 is 13 days old, 10.6.7 eight). `@storybook/nextjs-vite` peers accept Next `^16`, React `^19` and Vite `^8`: it runs `next/link`/`next/image` like the app, on Vite. The a11y addon runs axe-core in the browser (panel only, `test: "todo"`); the docs addon builds the autodocs pages. Development only, never shipped. Replaces the earlier 10.6.2 row (chosen at Task 0.1, before the install). |
| Vite (`vite`) | **8.3.4** (devDependency of `packages/design-system`) | 8.3.8 (checked 2026-11-18) | Builder of `@storybook/nextjs-vite` (peer `^5 \|\| … \|\| ^8`). Same version Vitest 4.1.12 already resolved in the lockfile, so no second copy. Task 2.3a. |
| `@tailwindcss/vite` | **4.3.3** (devDependency of `packages/design-system`) | 4.3.5 | Tailwind inside Storybook's Vite build, reading the package's own `css/tailwind.css` (peer Vite `^5.2 \|\| … \|\| ^8`). Same pin as `tailwindcss` (one Tailwind version in the repository). Task 2.3a. |
| Brand font files (Rubik, Nunito: latin subset, variable weight axis, `.woff2`) | **Fontsource 5.3.0** (`@fontsource-variable/rubik`, `@fontsource-variable/nunito`; files copied into `packages/design-system/assets/fonts/`, not a dependency) | 5.3.0 (2026-07-19; checked 2026-11-18) | Task 2.4a. Loaded with `next/font/local` (built into Next.js), so builds never reach Google Fonts. Provisional choice from 04 §3 (PO to confirm). SIL OFL 1.1, license texts next to the files, rows in `assets/LICENSES.md`. Updating a file changes rendering: regenerate the visual baselines in the same PR. |
| Zod (runtime validation, 02 §1) | **4.6.7** | 4.6.7 | Proposed schema library for env, route input and webhooks. Installed in Task 0.3. |
| ESLint (`eslint`, `@eslint/js`) | **9.39.5** | 10.13.0 | `eslint-config-next` (16.3.8, still at 16.4.6) bundles `eslint-plugin-react`, `-import` and `-jsx-a11y`, whose peer ranges stop at ESLint 9. Payload's template uses ESLint 9. (Added in Task 0.2.) |
| `eslint-config-next` | **16.4.6** (`packages/config`) | 16.4.6 | Same version as Next.js (Payload's template does the same). Moved from 16.3.8 on 2026-12-02. |
| `typescript-eslint` | **8.71.2** | 8.71.2 | Latest; supports TypeScript `<6.1`. |
| Prettier | **3.9.10** | 3.9.10 | Latest. |
| `eslint-plugin-better-tailwindcss` | **4.10.0** (dependency of `packages/config`, since Task 2.2a) | 4.10.0 (2026-10-19) | Lints Tailwind v4 classes against the generated theme (`no-unknown-classes`) and forbids arbitrary values (`no-restricted-classes`). Peer ranges: ESLint `^9`, Tailwind `^4.1.17`. Added in Task 2.1b (apps/web); moved to the shared config in Task 2.2a so the design system's components follow the same rules. |
| Lucide (`lucide-react`) | **1.61.0** (dependency of `packages/design-system` and `apps/web`) | 1.70.0 (2026-11-06; checked 2026-11-09) | The one open-license icon set of 04 §4 (ISC), tree-shaken (`sideEffects: false`, named imports). It publishes almost daily: the pin is the latest release at least two weeks old. Peer range accepts React 19. Task 2.2a. |
| Radix Tabs (`@radix-ui/react-tabs`) | **1.2.1** (dependency of `packages/design-system`) | 1.2.1 (2026-10-12; checked 2026-11-10) | The only headless widget library in the design system (Task 2.2c): HTML has no tabs element, and Radix implements the WAI-ARIA tabs pattern (roles, `aria-selected`/`aria-controls`, one Tab stop, arrow keys, Home/End). Accordion and Dialog use native `<details>` and `<dialog>` instead. MIT; peer range accepts React 19; ships `"use client"` itself. Brings 15 small `@radix-ui/*` packages from the same repository, nothing else. |
| Testing Library (`@testing-library/react`, `/dom`, `/user-event`) | **16.3.3 / 10.4.2 / 14.6.8** (devDependencies of `packages/design-system`) | same | Component tests by role, accessible name and keyboard. `@testing-library/react` peers: React `^18 \|\| ^19`, `@testing-library/dom` `^10`. Task 2.2a. |
| jsdom | **30.1.3** (devDependency of `packages/design-system`) | 31.0.0 (2026-11-05) | DOM for the component tests (Vitest accepts any version). 31.0.0 is a new major four days old at Task 2.2a; adopt it later. |
| axe-core / `@axe-core/playwright` | **4.14.0 / 4.14.0** (devDependencies of `packages/design-system` / `apps/web`) | same | Accessibility rules: in the component tests (jsdom, contrast off) and on the preview page in Chromium (WCAG 2.2 AA tags, contrast on), as 02 §16 asks. MPL-2.0, development only, never shipped. Task 2.2a. |
| React, Next.js, React types in `packages/design-system` | peers **19.2.9 / 16.4.6**, devDependencies at the same pins | — | The components render React and `next/link`; the package declares them as peers and installs the workspace pins for its own tests and typecheck. Task 2.2a. |
| Stylelint (`stylelint`) | **17.16.0** (devDependency of `apps/web`) | 18.0.0 (2026-11-03) | Forbids raw colors, font sizes and spacing in the application's CSS (ESLint has no such CSS rules). 18.0.0 is a new major released six days before Task 2.1b; adopt it later in a `chore(deps)` PR. Task 2.1b. |
| `@types/node` / `@types/react` / `@types/react-dom` | **24.19.2 / 19.2.18 / 19.2.7** | — | Latest patches of the Node 24 and React 19.2 lines. |
| Database | **PostgreSQL 18** (`postgres:18.6-trixie`, digest below) | 18.6 | ADR-005. Task 3.1: migrations and integration tests pass on 18.6, locally and in CI's `checks` job (service container, same digest). |
| esbuild | **0.28.2** (devDependency of `apps/web`) | 0.28.2 (2026-08-08) | Bundles the worker and the Docker healthcheck into single CommonJS files (Task 1.1b, decision D4). Its install script is not run (`allowBuilds: esbuild: false`): the platform binary comes from an optional dependency. |

### CI tooling (added in Task 0.6, verified 2026-10-18 from each project's latest GitHub release)

GitHub Actions are pinned to the **full commit SHA** of the release tag (tags can be moved, a SHA cannot),
with the version in a trailing comment. Upgrades are `chore(ci)` PRs that update SHA and comment together.

| Action / tool | Version | Commit SHA / digest | Notes |
|---|---|---|---|
| `actions/checkout` | **v7.0.1** | `3d3c42e5aac5ba805825da76410c181273ba90b1` | `persist-credentials: false`. |
| `pnpm/action-setup` | **v6.1.0** | `ea17c68df8912ef543352723c149a84f56e3d413` | Reads pnpm's version from `packageManager`. |
| `actions/setup-node` | **v7.1.0** | `949feb2413d6458794dcd2491c4babbbce0c15c1` | Node from `.nvmrc`; pnpm store cache. |
| `actions/cache` | **v6.1.0** | `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` | Turborepo local cache (`.turbo/cache`). |
| `actions/upload-artifact` | **v7.0.2** | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | Playwright report, on failure only. |
| shellcheck (Docker image `koalaman/shellcheck`) | **v0.11.0** | `sha256:61862eba1fcf09a484ebcc6feea46f1782532571a34ed51fedf90dd25f925a8d` | Lints every `*.sh` in the repository (Task 1.3). Latest release (2025-08-04). |
| gitleaks (Docker image `ghcr.io/gitleaks/gitleaks`) | **v8.30.1** | `sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f` | Run directly instead of `gitleaks-action` (fewer third-party parts, no licence question). |
| Playwright (Docker image `mcr.microsoft.com/playwright`) | **v1.64.1-noble** | `sha256:2f05f8a734509a7b3f26a912639488ee08f58a7b292d14d62271bcff9038768f` | Container of CI's `visual` job (Task 2.3b, checked 2026-11-18): same Playwright as the pinned `@playwright/test`, with its browsers and fonts, so screenshots match the committed baselines. Ubuntu 24.04. Upgrading it (or Playwright) changes rendering: regenerate the baselines in the same PR. `@playwright/test` 1.64.1 is also a devDependency of `packages/design-system` (same pin as `apps/web`). |

### Container base image (added in Task 1.1b, verified 2026-10-19)

| Image | Tag | Digest (multi-arch index) | Notes |
|---|---|---|---|
| Node.js | **`node:24.22.3-trixie-slim`** | `sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4` | Build and runtime stages of `apps/web/Dockerfile` (decision D3). Debian 13 slim. Moved from 24.22.0 in Task 3.1 (Payload's `engines`, checked 2026-11-25). Upgrades are `chore(deps)` PRs that change tag and digest together. |

### Server stack images (added in Task 1.4, verified 2026-10-20)

| Image | Tag | Digest (multi-arch index) | Notes |
|---|---|---|---|
| Caddy | **`caddy:2.11.7-alpine`** | `sha256:d8542f48d34a9cf4e4c11a478865229840e87e4c96ea3f439101f31a5d35f75f` | Edge proxy, `infra/server/compose.edge.yaml` (ADR-023). Latest release (2026-10-03). Stock image: no plugins needed. |
| PostgreSQL | **`postgres:18.6-trixie`** | `sha256:74935e72241653ca55e0414067e6d8763aceb8a810eb51b452253ec3dcfc4336` | One per stack, `infra/server/compose.base.yaml` (ADR-005). 18.6 is the current minor of the current major. Same digest for local development (`infra/local/compose.yaml`) and CI's `checks` service container (Task 3.1). |
| curl (test only) | **`curlimages/curl:8.23.0`** | `sha256:a134550be58ab783810e613ae96fd253c38f7bdd16d9bf9be350700c7a29ac06` | Client of `infra/server/test/smoke-stacks.sh` (presents the test client certificate). Never deployed. |
| Docker CLI | **`docker:29.9.1-cli`** | `sha256:6fae2214c3121a28d5aa639d09032f61310b7c9c75ffbad1025f261a1b621800` | Deploy agent, `infra/server/compose.deploy-agent.yaml` (ADR-024; added 2026-10-20). Includes Compose v5.6.0 and buildx. |
| Tailscale | **`tailscale/tailscale:v1.104.2`** | `sha256:b11583ad2e93e4671128538c88cf11f460444a5d7e449311dd1933a400ab849d` | Public access to recette in the test phase, `infra/server/compose.funnel.yaml` (ADR-025; added 2026-10-26). Latest stable (2026-10-21). |
| Registry (test only) | **`registry:3.1.2`** | `sha256:ddf754342cfc8acc51a56d5d0ab6af06826461864460636d8bd5c546dab2a7b8` | Stand-in for GHCR in `infra/server/test/smoke-deploy.sh` (added 2026-10-20). Never deployed. |
| rclone | **`rclone/rclone:1.75.2`** | `sha256:2687085f718d3c628f7fdfb77c52a1d344332aed543110bb88088f2c70d43eb5` | Its static binary is copied into the backup image, `infra/server/backup/Dockerfile` (ADR-026; added 2026-11-01). Latest release (2026-10-09). Debian trixie has 1.60.1. |
| age | **Debian package `age=1.2.1-1*`** | — (version pin; the `*` accepts Debian's per-architecture rebuild suffix) | Installed in the backup image on top of the pinned Postgres image (ADR-026; added 2026-11-01). Candidate on amd64: `1.2.1-1+b5`. Upstream is 1.3.2. |

## Consequences

- Dependabot or manual upgrade PRs must keep `@payloadcms/*` in lockstep and stay inside Payload's
  Next.js/React peer ranges.
- Each later task that installs one of these packages re-checks the registry and notes any newer patch.
- The TypeScript compiler options decision (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  02 §1) is taken in Task 0.2, when the tsconfig is written, and recorded in a separate ADR.

## Revisit when

- Node 26 becomes LTS (2026-10-28) **and** Payload builds with it → consider moving.
- Payload's template moves to Next 16.5+/17, TypeScript 6+/7, Vitest 5 or pnpm 12 (it moved to Next 16.4.6 with 3.94.x: done 2026-12-02).
- A security advisory affects a pinned version.

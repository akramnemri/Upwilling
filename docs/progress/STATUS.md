# STATUS

Updated: 2026-12-30 by Claude (coordinating session — M7 and M8 are built, all switched off until the decisions they wait for. Recette runs
with the sample content, and the PO video is recorded.)

## Handoff for the next session (read first)
- **Working mode** (supervisor, 2026-12-28): autopilot, no "go" for obvious choices; several tasks and milestones in
  parallel; quality over speed. The PO is unavailable: take the best reversible default, prefer free, simple and
  professional options, and record it as provisional. This lifts, for now, the rule "no M5+ before the decision session".
  **The agent runs the manual tests itself**, with synthetic accounts on a local database, **and merges into `develop`**
  once CI is green on the latest commit and its own review and test passed (supervisor, 2026-12-28). `main`, production,
  servers, real accounts and legal content stay human-only.
- **One coordinating session** merges every PR and edits this file. The other sessions push their branch, open a PR with
  "STATUS notes", and never merge. When a session is replaced, it commits, pushes and writes down its branch, what is
  done, what is left, its database, its port and its open problems, and stops before the new one starts.
- **One migration PR at a time**: after each merge the others update from `develop` and regenerate theirs, so that it
  stays last.
- Parallel sessions use a throwaway database, `upwilling-parallel-postgres` (127.0.0.1:55433), one database pair per task
  (`dev_*`, `test_*`; `TEST_DATABASE_URL`). It can be deleted when they are done. Dev servers on the same `*.localhost`
  names share cookies whatever the port: logging in on one logs the others out. Local cache refresh works only with the
  site on port 3000 **and the worker running** (`core/revalidation/task.ts`): one session at a time. Without the worker, a
  switch turned on in the admin never shows on the public pages. Run unit tests without `DATABASE_URL` in the
  shell: one readiness test expects it to be absent.
- Recette refuses `pnpm seed` on purpose (its administrator's password is public here): sample content comes from a separate script without
  accounts (`docs/runbooks/sample-content.md`), run by the supervisor.
- **M3 is closed** (supervisor, 2026-12-10, after the Essai 4 report); its follow-up (PR #54) is merged and tested.
- **M4 started before the server move** (supervisor, 2026-12-28). The move of recette to the client's development server
  (ADR-027) is **postponed**: the machine is not available. Everything is ready, nothing has run there; **recette stays on
  the laptop**. The machine: administered by the client, reachable only through the client's Tailscale, x86_64,
  Ubuntu 26.04, 14 GiB RAM. **Recette only**, synthetic data only; production waits for a rented VPS and the domain.
  The supervisor runs `docs/runbooks/dev-server.md`; the agent never connects to it. The laptop stays as the
  standby: its deploy agent stops only after the runbook's §10 checklist passes (supervisor). The domain is still
  not on Cloudflare, so public access stays on Tailscale Funnel, same three names (moved at cutover, §9).
  The client's name, the logins and the machine's address are kept out of this public repository.
- **M3 started on 2026-11-25, in parallel with M2** (supervisor's choice): M2 is not formally closed, the PO design
  review on `/dev/demo` is still pending. **3.1** (split into 3.1a local+CI and 3.1b servers) is merged and runs on
  recette with Payload's admin. **3.2** (tenants) is merged and on recette. **3.3** (roles) is merged and on recette.
  **3.4a–3.4e** (email and jobs, public accounts, password reset, rate limits + CSRF allowlist, Turnstile) are
  merged and on recette. **3.5** is split (supervisor, 2026-12-09): **3.5a** failed jobs in the admin (merged, on recette), **3.5b** cache
  revalidation across containers (merged, on recette), **3.5c** per-site kill switches (merged, on
  recette). **3.6** (Essai 4 report) is merged.
- **Local development needs PostgreSQL now:** `docker compose -f infra/local/compose.yaml up -d postgres`
  (127.0.0.1:55432, 256 MB limit, no auto-restart; port 5432 is taken by another program on the supervisor's laptop).
  Then `pnpm --filter @upwilling/web migrate` and `seed`. README "Setup" has the steps. Public pages work without it.
- **M2 is under way.** Tasks 2.1 (tokens, Tailwind theme + lint), 2.2 (2.2a–c components), 2.3 (2.3a Storybook,
  2.3b visual regression) and 2.4 (2.4a fonts, 2.4b `SiteHeader`/`SiteFooter`/page layout on `/dev/site` only) are
  merged, and **2.5** (2.5a static sections, 2.5b interactive sections, 2.5c the rest + `/dev/demo` per brand) is
  merged too, and **2.6** (Essai 2 proof and report) is merged; the PO design review then closes M2. Essai 2 report: `docs/phase0/essai-2.md`. Technology overview: `docs/tech-stack.md`. How-to:
  `packages/design-system/README.md`. Previews: `/dev/demo` (for the PO), `/dev/tokens`, `/dev/components` and
  `/dev/site` on either site host (local, recette), and Storybook (`pnpm --filter @upwilling/design-system storybook`).
- **Production approval, one-off exception:** on 2026-11-06 the supervisor's own approval of the first production
  deployment did not register (CI run 42240836809 on `main`, `a7e47a8`, PR #21); they told the agent "you do the
  approve", and the agent approved it through the GitHub API with a comment saying so. Checked 2026-11-09: the
  `production` image tag has the same digest as `a7e47a8`; no production stack runs anywhere. **Not a standing
  permission**: never approve a production deployment again without a new explicit instruction for that run.
- **M1 is closed** (supervisor, 2026-11-06) and promoted (`main` = `a7e47a8`). The first live production deploy
  happens on the real server. Essai 1 report: `docs/phase0/essai-1.md` (M1 details: there and PRs #9–#21).
- **No branch protection exists** on `develop` or `main` (re-checked 2026-11-09: no rulesets, no classic
  protection). Only discipline enforces PRs and green CI. Production is still gated by its environment (the
  supervisor as required reviewer, `main` only). See "Waiting on human".
- **Backups run on the laptop** since 2026-11-01: `C:\upwilling-server\backup` (project `upwilling-backup`), files in
  `C:\upwilling-server\backups`. Set up by the agent at the supervisor's request: ADR-025's agreed exception.
- **The private key** is the file `age-key.txt` in `%USERPROFILE%\upwilling-backup-key`, generated by the agent and never
  displayed. Never print it. The supervisor still has to copy it into their password manager (see "Waiting on human").
- **After a merge, watch CI on `develop` as well as recette:** a failed job skips publish and deploy, silently for
  anyone looking only at recette. On 2026-11-01 the agent waited 20 minutes on recette while CI had already failed.
- **The laptop overheats** (supervisor, 2026-11-01; they closed Docker Desktop for that reason). Keep local runs light:
  one smoke test rather than all of them when CI covers the rest, and never start Docker Desktop for the supervisor.
- **Hosting for the test phase** (supervisor, 2026-10-20): the domain and the server are not ready, so the
  **supervisor's laptop is the server**, and public access must be free with no bank card. Pull-based deploys
  (ADR-024, accepted); public access through Tailscale Funnel (ADR-025, accepted, Task 1.5c).
- **Recette was down 2026-11-13 → 2026-11-19:** all 11 UpWilling containers had been stopped by hand at the same
  moment (16:37 UTC); `unless-stopped` does not restart containers stopped that way when Docker Desktop starts. The
  agent restarted them at the supervisor's request (`docker start`, database first); the agent then deployed
  `c6c6dc1`. If recette is down while Docker Desktop runs, check `docker ps -a --filter name=upwilling` first.
- **Recette runs on the laptop** since 2026-10-26: `C:\upwilling-server\agent` (deploy agent, `DEPLOY_STACKS=recette`
  by default) deployed `93903a4` automatically; `C:\upwilling-server\recette\.env` holds the generated database
  password (never displayed). Set up by the agent at the supervisor's request: agreed exception, ADR-025.
- **Recette is public** since 2026-10-26 behind its password: `https://{upwilling,careerboost,admin}-recette.
  tail3810a7.ts.net` (`C:\upwilling-server\funnel`, project `upwilling-funnel`; tailnet policy per runbook
  `local-server.md` §9a, including the grant for the Funnel relay). Login user `recette`; the password is in
  `funnel\.env` (generated, never displayed). The auth key was removed and revoked; devices keep their identity.
- **Tailscale secrets:** never ask for a key in the chat; the supervisor writes it into `.env` (an earlier key
  pasted in the chat was revoked, 2026-10-20).
- Oracle Cloud (ADR-021) is superseded by ADR-027 (never created). The Cloudflare setup (ADR-023) stays the plan
  once the domain is available.

## Current position
- Milestone: **M4 — Spikes & decision session**, started 2026-12-28. M3 closed 2026-12-10. **M2** waits only for the PO
  design review (all its tasks merged). M1 closed 2026-11-06.
- `develop` = PR #125 (2026-12-30), plus the PR that carries this update (recette and Stripe).
- **M4:** both spikes done, code never merged: `spike/essai-5-lms` (kept until M8) and `spike/essai-6-payments` (kept
  until M7). The synthesis (4.3) is written; **the decision session with the PO has not taken place**.
- **M5:** 5.1–5.8 merged, and the code side of the launch (5.9a). **5.9 itself is not done**: what blocks it, and who does it, is in
  `docs/progress/launch-careerboost-review.md`; the steps are in `docs/runbooks/launch-careerboost.md`. Monthly donations: later.
- **M6:** all four tasks merged (6.1–6.4). Played on recette on 2026-12-29 (see below): catalogue, sessions, seats, forms.
- **M7:** built for companies (7.1 to 7.5): orders by card and by transfer, promo codes, invoices, purchase statistics. All off by default.
  Left: the answers of the PO and the accountant, a real Stripe account, and sales to individuals, which wait for the lawyer.
- **M8:** 8.1 to 8.5 merged; learners' access is off by default. 8.6: the trainer guide is written (`docs/guides/trainer.md`); the pilot
  course with the PO is left.
- **M9:** 9.1 and 9.2 merged. The analytics database is off until a server has its two passwords (`docs/runbooks/analytics-database.md`).
  9.3 (Metabase) needs the server; ADR-044 has four questions for the PO.
- **Recette runs again since 2026-12-29, 14:24 UTC**, at the supervisor's request, on the latest `develop`. The supervisor added the sample
  content (45 items). Checked in the supervisor's browser: every page linked from both sites (24 and 17) answers, images load, the catalogue
  filters, the 32 screens of the admin open. Then with a synthetic account (`test-recette-1@example.test`): sign-up and its email, contact and
  volunteer forms, one login for both sites and logout from both, seat held then cancelled (seats counted back), invitation to the course by
  email, its 9 lessons, progress and file, and no staff list readable by that account. Company order, membership and donation refuse
  politely: recette has **no Stripe key**, so no card payment was tried. **Bank transfer, end to end** (invented company and bank details):
  order, seat held, invoice by email as PDF, a wrong amount refused, the right one recorded; then seat confirmed, invoice marked paid,
  emails to the buyer and to the participant (invitation to the course). Switched on for the demonstration: company orders, bank
  transfers, online courses (academy), memberships, donations (Career Boost, whose
  « Réglages du site » document was created). To stop and start it: database first,
  then backup and sites, funnel, and the deploy agent last. « Mesure d’audience » is on for both sites since 2026-12-30: page views sent from
  inside recette are counted and rounded in the admin. A real browser is never counted on recette (its outer password refuses `/mesure`,
  which is sent without credentials), and the course and purchase figures only cover what is created after the switch.
- An update of recette can fail when the laptop is very busy (2026-12-30, 12:11 UTC: a site not healthy in time): the agent restored the
  previous version by itself, and the next one installed normally.
- **Known, kept as they are:** « Créer » in « Pages » saves an empty draft at once: it comes with the autosave that feeds the live preview, and
  the only setting that stops it would also refuse to save an unfinished page. « Réglages de vente » answers « Non autorisé » to a site
  manager until a super admin has filled it in, once per site: do it when a site is set up.
- **Recette is connected to Stripe in test mode (2026-12-30)**: one test account for both sites, through two `stripe listen` containers
  (`docs/integrations/stripe.md`). A company order (1 500 €), a membership and a donation (10 € each) were paid by the supervisor with the
  test card: order confirmed, membership active, course access, SPECIMEN invoice and two receipts sent. The last two events were missed while the
  listeners were cut off, then sent again by hand. Memberships and donations also offer the other methods enabled in the Stripe account
  (Bancontact, EPS): the PO chooses them in Stripe's Dashboard. A refused card and 3-D Secure work too. Still to try: a delayed method, a refund.
- **Video for the PO:** recorded and reviewed, 18 chapters in French with subtitles, 29 min 36 (`docs/guides/video-po.md`). The files and the
  recording tools are on the supervisor's laptop, not in the repository. The supervisor sends it to the PO.
- GitHub environments (re-checked 2026-11-06): `production` has the supervisor as required reviewer and accepts `main`
  only; `recette` accepts `develop` only. Branch rules: none exist (see the handoff).
- Docker Desktop starts only when the supervisor works on the project (supervisor, 2026-10-26): recette is offline
  otherwise, the deploy check warns, and the agent catches up on the next start (runbook §2). Passwords saved.
- A merge to `develop` reaches recette with no manual step (checked end to end 2026-11-01 and 2026-11-06).
- Still open from M1 (split of Task 1.6, supervisor 2026-11-01): **1.6b** Sentry, after the supervisor creates the
  organization (the storage location is chosen at creation and can never change: pick EU); **1.6c** uptime monitor,
  deferred until a server exists (`/api/ready` is behind the recette password, and the laptop is often off).

## Last completed tasks
- 0.1 — Verify versions and record foundational ADRs — merged 2026-10-18 (PR #1, `efd7107`)
- 0.2 — Monorepo scaffold — merged 2026-10-18 (PR #3, `38fefa5`)
- 0.3 — Local infrastructure & environment validation — merged 2026-10-18 (PR #4, `c2699cd`)
- 0.4 — Error, logging & request-context foundation — merged 2026-10-18 (PR #5, `c15a88c`)
- 0.5 — Testing foundation — merged 2026-10-18 (PR #7, `10c2379`), manual test passed
- 0.6 — CI pipeline — merged 2026-10-18 (PR #8, `60e3ad9`), manual test passed (M0 closed)
- 1.1a — Role and host routing — merged 2026-10-19 (PR #9, `58acca2`), manual test waived by the supervisor
- 1.1b — Docker image with container roles — merged 2026-10-19 (PR #10, `29fa6df`), manual test waived
- 1.2 — Branded "under construction" pages — merged 2026-10-20 (PR #11, `7745d4d`) at the supervisor's request,
  manual test (phone width, Lighthouse) not reported; PO inputs still open (contact emails, academy logo, copy)
- 1.3 — Server provisioning runbook & scripts — merged 2026-10-20 (PR #12, `b04c200`), manual test waived, real run
  deferred (no server). Merged despite SonarCloud's `docker:S6471` at the supervisor's request ("merge").
- 1.4 — Compose projects & Caddy — merged 2026-10-20 (PR #13, `2c4cc44`), manual test waived (no server).
  Supervisor decisions: PostgreSQL confirmed (ADR-005), separate edge project, basic auth on recette-admin, ADR-023 accepted.
- 1.5a — Image publishing to GHCR, `GET /api/version` — merged 2026-10-20 (PR #14), reviewed by the supervisor;
  publish verified 2026-10-20: CI on develop green, package made public by the supervisor, `imagetools inspect`
  shows linux/amd64 + linux/arm64 anonymously, and the pulled image reports its commit on `/api/version`.
- 1.5b — Pull-based deploys (promote/rollback workflows, deploy agent) — merged 2026-10-26 (PR #15), reviewed by
  the supervisor, ADR-024 accepted; manual test passed 2026-10-26 (agent set up by the agent at the supervisor's
  request, recette deployed `93903a4` automatically, version and readiness checked).
- 1.5c — Test-phase public access to recette (Tailscale Funnel) — merged 2026-10-26 (PR #16), live start done by the
  agent with the supervisor (console steps by the supervisor), checked from outside; ADR-025 accepted.
- 1.6a — Encrypted backups and restore into recette — merged 2026-11-01 (PR #17, `0d57102`), deployed; ADR-026
  proposed; manual test passed 2026-11-01 (restore proof run by the agent at the supervisor's request).
- (no task) — Smoke test race (`grep -q` under `pipefail`) — merged 2026-11-06 (PR #18, `b3d43f4`), deployed first try.
- 1.7 — Essai 1 report — merged 2026-11-06 (PR #19, `956bd35`); rollback drill passed live the same day (M1 closed).
- (no task) — M1 promotion: `chore/reconcile-main` (PR #20, `ours` merge) then `develop → main` (PR #21, `a7e47a8`,
  merge commits); `production` image tag moved to `a7e47a8` on 2026-11-06 (approved by the agent on the
  supervisor's explicit instruction, see the handoff). No production stack runs.
- 2.1a — Design tokens & theming pipeline — merged 2026-11-09 (PR #22, `364241e`, squash-merged by the agent at
  the supervisor's request), manual test passed; SonarCloud findings fixed before the merge (`toSorted` with a
  comparator, `Readonly` props, `.sonarcloud.properties` keeping the generated token files out of duplication
  checks). CI on `develop` green; recette picks it up at the next Docker Desktop start.
- 2.1b — Tailwind v4 mapping + design-token lint rules — merged 2026-11-09 (PR #23, `3703398`, squash-merged by
  the agent at the supervisor's request), manual test passed. CI on `develop` green; recette at the next start.
- 2.2a — Design-system foundations + static primitives — merged 2026-11-09 (PR #24, `859e749`, squash-merged by
  the agent at the supervisor's request), manual test passed (keyboard walkthrough of `/dev/components`).
- 2.2b — Form components and pending submissions — merged 2026-11-10 (PR #25, `45a2ee3`, squash-merged by the
  agent at the supervisor's request), manual test passed. CI on `develop` green, the recette tag moved; recette
  installs it at the next Docker Desktop start.
- 2.2c — Interactive components (Accordion, Tabs, Dialog, Breadcrumbs) — merged 2026-11-10 (PR #26, `6b02f88`,
  squash-merged by the agent at the supervisor's request), manual test passed. CI on `develop` green, the recette tag
  moved; recette installs it at the next Docker Desktop start.
- 2.3a — Storybook (brand toolbar, a11y and docs addons, 143 stories) — merged 2026-11-18 (PR #27, `9b2ec50`,
  squash-merged by the agent at the supervisor's request), manual test passed (run by the agent with the supervisor:
  brand switch, axe on every story in both brands = 0 violations, pending SubmitButton, open Dialog). CI on `develop`:
  `publish (arm64)` failed once on GHCR `unknown blob` (registry side); re-run of the failed jobs green, recette tag moved.
- 2.3b — Visual regression (Playwright screenshots of every story in both brands, CI job `visual`) — merged
  2026-11-18 (PR #28, `9959952`, squash-merged by the agent at the supervisor's request), manual test passed (run by
  the agent at the supervisor's request on draft PR #29, since closed and its branch deleted: a changed Career Boost
  blue failed `visual` with diffs in `careerboost` only). CI on `develop` green on the first run, recette tag moved;
  recette installs it at the next Docker Desktop start.
- 2.4a — Self-hosted fonts (Rubik, Nunito, `next/font/local`, also in Storybook) — merged 2026-11-18 (PR #30,
  `72f6c4c`, squash-merged by the agent at the supervisor's request), manual test run by the agent at the supervisor's
  request (CLS 0.006 at 375 px, 0.003 at 1024 px, fonts from each site's own host). Baselines regenerated from CI
  run 44391637789 (260 of 284 changed). CI on `develop` green on the first run, recette tag moved.
- 2.4b — Header, footer & layout (`SiteHeader`, `SiteFooter`, `SiteLayout` on `/dev/site`) — merged 2026-11-19 (PR #31,
  `c6c6dc1`, squash-merged by the agent at the supervisor's request), manual test run by the agent at the supervisor's
  request (keyboard menu, anchor below the header, CLS 0 on both hosts). Before the merge, a SonarCloud quality-gate
  failure (S1082, click handler on the menu panel) was fixed in `9abb6de`. CI on `develop` green, recette tag moved.
- Docs: `docs/tech-stack.md` (technologies, versions, reasons; summarizes ADR-018 and the ADRs) — merged 2026-11-19
  (PR #32, `53090de`) at the supervisor's request.
- 2.5a — Section patterns, static part (`Hero` + `HeroPanel`, `StatsBand`, `PainPoints`, `AudienceTracks`,
  `FeatureBento`, `ProcessSteps`) — merged 2026-11-25 (PR #33, `e816f6d`, squash-merged by the agent at the
  supervisor's request), manual test run by the agent at the supervisor's request (axe-core on the 16 stories × 2
  brands: 0 violations; no horizontal scroll at 375 px). 32 new baselines; the hero panel's phone spacing was fixed
  after the first review. CI on `develop` green, recette tag moved.
- 2.5b — Section patterns, interactive part (`LogoStrip`, `CatalogueGrid`, `PricingTiers`, `FaqAccordion`,
  `Testimonials`) — merged 2026-11-25 (PR #34, `31924c6`, squash-merged by the agent at the supervisor's request),
  manual test run by the agent at the supervisor's request (axe on 13 stories × 2 brands: 0 violations; strip motion,
  pause on hover, focus and checkbox, and reduced motion checked in headless Chromium; catalogue tabs by keyboard).
  26 new baselines. CI on `develop` green, recette tag moved.
- 2.5c — Section patterns, last part (`ContactCta`, `NewsGrid`, `DocumentList`, `RichTextSection`) and `/dev/demo`
  per brand, `essai-2.md` skeleton — merged 2026-11-25 (PR #35, `c710238`, squash-merged by the agent at the
  supervisor's request), manual test run by the agent at the supervisor's request (phone menu anchors on both hosts,
  axe on both demo pages and the 8 new stories × 2 brands: 0 violations). 16 new baselines. CI on `develop` green,
  recette tag moved.
- 2.6 — Essai 2 proof & report (`docs/phase0/essai-2.md`, visual tolerance 0.05) — merged 2026-11-25 (PR #38,
  `6ad35ac`, squash), CI on `develop` green. M2 closes after the PO design review.
- 3.1a — Install Payload (local + CI) — merged 2026-11-26 (PR #39, `fd27dac`, squash, by the agent at the
  supervisor's request), manual test passed (run by the agent at the supervisor's request, 2026-11-26). Recette
  deployed it with the database steps skipped (release older than 3.1b).
- 3.1b — Payload on the servers — merged 2026-11-26 (PR #40, `6614ff1`, squash, by the agent at the supervisor's
  request, after merging `develop` into its branch to absorb #39's squash). Recette deployed it: pre-migration
  backup `recette-app-20261126T001303Z.dump.age`, migration `20261125_185819_initial`, switch; admin login 200,
  readiness `database: ok`, every table owned by `app`, media volume writable. First recette admin
  (`admin@example.test`) created by the agent at the supervisor's request; password only in
  `C:\upwilling-server\recette\first-admin-login.txt` (never displayed); first-register now refused (403).
  Still to see: an upload surviving a later deploy.
- 3.2 — Tenants & tenant-scoped content — merged 2026-12-02 (PR #41, `f6faf9e`, squash), manual test passed
  (2026-12-02, agent at the supervisor's request). `@payloadcms/plugin-multi-tenant`, `tenants`, per-site
  `site-settings` and `pages`, `/[slug]` per host, isolation matrix. Details: ADR-002 update.
- (no task) — Payload 3.94.2 + Next.js 16.4.6 — merged 2026-12-02 (PR #42, `f942afe`); the 3.2 plugin workaround
  removed; ADR-018 updated. Its first recette deploy failed on a cold readiness probe and rolled back.
- (no task) — Readiness survives a cold Payload start — merged 2026-12-03 (PR #43, `6dd7cfd`): the deploy agent
  retries `/api/ready` for 90 s, servers warm Payload up at boot (`lib/payload-warm-up.ts`). Recette runs `6dd7cfd`.
- (M3 follow-up) — French message for a duplicate site settings document — merged 2026-12-10 (PR #54, `9f1ee8b`,
  squash, by the agent at the supervisor's request) after green CI; `develop` CI green through publish and
  `deploy-recette`; recette (cms, both web, worker) runs `9f1ee8b`, healthy. Manual test **passed** on recette
  (supervisor, 2026-12-10). A `beforeChange` hook on `site-settings` (create only) answers « Ce site a déjà ses
  réglages. … » instead of Payload's unique-index message.
- 3.6 — Essai 4 report — merged 2026-12-10 (PR #53, `6d7733b`, squash, by the agent at the supervisor's request)
  after green CI; `develop` CI green through publish and `deploy-recette`. Reviewed by the supervisor (documentation
  only, no manual test). Conclusive; recommends confirming ADR-002 (PO, Task 4.3). **M3 closed** by the supervisor
  the same day. Report: `docs/phase0/essai-4.md`.
- 3.5c — Per-site kill switches — merged 2026-12-10 (PR #52, `49e7b21`, squash, by the agent at the supervisor's
  request) after green CI; `develop` CI green through publish; recette runs `49e7b21`. Manual test **passed** on
  recette (supervisor, 2026-12-10): recette had no settings documents, so the supervisor created the UpWilling
  Académie settings in « Réglages des sites »; demo switch off → the home page showed « Cette rubrique est
  momentanément indisponible. », on → the contact line again. Side notes: saving the still-open create form again
  gave « Le champ suivant n'est pas valide : tenant » (one settings document per site; the first save had
  succeeded): unclear admin message, follow-up proposed in the Essai 4 report. The home page's contact line comes
  from static code (`under-construction.ts`), not from the settings' « Adresse de contact ». Details: ADR-007 update.
- 3.5b — Cache revalidation across containers — merged 2026-12-10 (PR #51, `72f7caf`, squash, by the agent at the
  supervisor's request) after green CI; `develop` CI green through publish and `deploy-recette`; recette runs
  `72f7caf`. Manual test **passed** on recette (supervisor, 2026-12-10): recette had no pages (the seed never runs
  there), so the supervisor created and published « À propos (test 3.5b) » (`a-propos`, UpWilling Académie): the first
  reload still showed « Page introuvable » (stale cached list, expected with `revalidateTag(tag, "max")`), the second
  showed the page; a title change appeared the same way. That test page stays on recette. Side notes: the auto-mode
  classifier refused turning on PR Auto-fix and `docker exec` into recette containers; the global 404 page has no
  site styling (pre-existing). Details: ADR-007 update.
- 3.5a — Failed jobs in the admin, 90-day retention — merged 2026-12-09 (PR #50, `88a7307`, squash, by the agent at
  the supervisor's request), deployed on recette (release `88a7307` seen, both worker maintenance steps ran).
  **Manual test partly skipped by the supervisor** (2026-12-10): the worker stop → sign-up → « Tâches de fond » →
  worker start part was not run; the admin view was checked only on the local dev server by the agent. The agent
  stopped the recette worker for the test and started it again after the skip. Details: ADR-007 update.
- 3.4e — Turnstile on sign-up — merged 2026-12-09 (PR #49, `b2b0589`, squash, by the agent at the supervisor's
  request), deployed on recette with Cloudflare's test keys (D3). First CI run failed on the new e2e (Next's route
  announcer also has `role="alert"`; fixed by scoping to the region). **Manual test skipped by the supervisor**;
  agent checks from the recette containers only: both sign-up pages send the test site key, `siteverify` reachable
  from the web container. Still open (human): production widget and keys before the next production deploy;
  privacy-notice wording. Details: ADR-006 update.
- 3.4d — Rate limits, CSRF allowlist, lockout review — merged 2026-12-08 (PR #48, `12f726c`, squash, by the agent at
  the supervisor's request), deployed on recette. Manual test accepted as passed by the supervisor: the admin reset
  path checked live by the agent (200, then 429, 429; one email), the per-IP login counter seen counting on recette;
  the 11th-login message is covered by CI's e2e (the supervisor's tries hit the account lockout instead), the site
  reset limit by integration tests. Optional, still open: refresh the funnel's `caddy\Caddyfile.funnel` copy
  (adds X-Real-IP). Details: ADR-006 update.
- 3.4c — Password reset — merged 2026-12-08 (PR #47, `8442858`, squash, by the agent at the supervisor's request),
  manual test passed on recette (steps 1–5 by the supervisor in Edge, 6–7 by the agent through the cms container
  and Mailpit). Known, not fixed: Payload's admin shows an English toast for a refused short password; recette's
  admin reset emails come from « UpWilling » (the site-settings name: content, not code). Synthetic account
  `reset-recette@example.test` stays on recette. Details: ADR-006 update.
- 3.4b — Public accounts on both sites — merged 2026-12-08 (PR #46, `ae76d89`, squash, by the agent at the
  supervisor's request), manual test on recette passed (supervisor, 2026-12-08: sign-up, Career Boost link,
  single-use verification, wrong password, shared session on both sites with the cookie on the tailnet domain
  (HttpOnly, Secure, Lax), logout everywhere, `accountExists`, lockout, `/compte` 404 on the admin host, admin
  login; D5 confirmed: server actions work through the Funnel). CI caught `instanceof` failing on Payload errors in
  the production build: `isPayloadError()` matches by name. Details: ADR-006.
- 3.4a — Email and jobs foundation — merged 2026-12-07 (PR #45, `1cb3f3e`, squash, by the agent at the
  supervisor's request), manual test passed (agent, at the supervisor's request; it found and fixed a worker crash
  when PostgreSQL stops under it); recette runs `1cb3f3e` with its Mailpit. `@payloadcms/email-nodemailer`,
  `notifications` module (templates + `sendEmail` task, 5 attempts), worker bundle with Payload, recette Mailpit on
  127.0.0.1:8026 (the one named exception of the smoke test's port check, supervisor). Production needs Brevo's
  SMTP values in its `.env` before the next production deploy. Details: ADR-012, ADR-018.
- 3.3 — Users, roles & access helpers — merged 2026-12-07 (PR #44, `90dae3a`, squash, by the agent at the
  supervisor's request), manual test passed (agent, local admin, each seed account); recette runs `90dae3a`.
  `users.roles` (`superAdmin`/`staff`/`trainer`, none = public) + per-site `editor`/`manager`, helpers in
  `core/access/` (`roles.ts`, `rules.ts`), migration `20261203_130255_roles` (existing accounts → super admin),
  full role matrix in `tenancy.test.ts`; content collections hidden from non-staff in the admin. Details: ADR-006 update.
- Server move, preparation — merged 2026-12-10 (PR #55, `d3475c7`): ADR-027, runbook `docs/runbooks/dev-server.md`,
  `provision.sh` / `verify.sh --shared-host`, tested in a container only. The move itself is postponed.

- 4.1 — [SPIKE] Minimal LMS (Essai 5) — report merged 2026-12-28 (PR #60, `c8cbdbf`). Tested by the agent as trainer,
  manager and learner. Still open: a timed test by a non-developer, one real lesson.
- (no task) — Admin users' avatars no longer send a hash of their email to Gravatar — merged 2026-12-28 (PR #59, `34443a5`)
- 5.4 — Contact and volunteer forms (CB-07) — merged 2026-12-28 (PR #58, `1ce9b50`), manual test by the agent passed.
  Module `forms`, `docs/modules/forms.md`.
- 4.2 — [SPIKE] Payments and invoicing (Essai 6) — report merged 2026-12-28 (PR #63, `c0ac4b1`), with
  `docs/phase0/po-legal-brief.md`. Nothing was tested on real Stripe; no accountant has seen the sample invoice.
- 6.1 — Trainings and catalogue (AC-01, AC-02, AC-22) — merged 2026-12-28 (PR #57, `0100cc8`), manual test by the agent
  passed. Module `catalog`, `docs/catalog.md`. Its review also fixed a bug in `pages`: a document unpublished while a
  draft was pending stayed online until its cache expired.
- 4.3 — Phase 0 synthesis, document only — merged 2026-12-28 (PR #64, `e541896`): `docs/phase0/synthesis.md`.
- 5.1 — Page builder, draft preview, per-site media — merged 2026-12-28 (PR #62, `4098f33`), manual test by the agent passed.
  CI now empties, migrates and seeds the database again before the e2e tests.
- 6.2 — Public sessions, seats and waitlist (AC-05, AC-06, no payment) — merged 2026-12-28 (PR #68, `2da2ae5`), manual test by
  the agent passed (8 people at once on the last seat: one seat held, 7 on the waitlist). `docs/sessions.md`. For M7:
  `confirmReservation`; the provisional payment notice on `/compte/reservations` becomes the payment button.
- 5.2 — Navigation, legal page templates, redirects, SEO — merged 2026-12-28 (PR #69, `75d31d3`), manual test by the agent passed.
- 5.3 — News, with highlighting on the other site (CB-05) — merged 2026-12-28 (PR #67, `1e26440`), manual test by the agent passed.
  `docs/modules/news.md`. Its review also closed a gap: rich-text links (`javascript:`, `data:`) are now refused on save.
- 6.3 — In-company requests and appointment link (AC-07, AC-17) — merged 2026-12-28 (PR #71, `88fd063`), manual test by the
  agent passed. `docs/requests.md`.
- 6.4 — Academy blog and regulatory pages (AC-14, AC-15) — merged 2026-12-28 (PR #72, `c2e5d05`), manual test by the agent
  passed. The blog reuses `news`; three academy-only templates with visible gaps. `docs/modules/legal-pages.md`.
- Payment core and Stripe simulator (base of 5.5, ADR-011) — merged 2026-12-28 (PR #74, `e28fa5f`, replaces #70), manual test by
  the agent passed (forged, repeated and unordered events, wrong amounts, roles). Never run against the real Stripe.
  `docs/modules/commerce.md`. Rule: an order is only updated under its lock (`lockOrder` then `updateLockedOrder`).
- 5.8a — Analytics server events (DA-01, DA-06) — merged 2026-12-28 (PR #73, `ce667eb`), manual test by the agent passed.
  `docs/modules/analytics.md`. « Mesure d'audience » is off by default; `FEATURE_DEFAULTS` holds each switch's default.
- (no task) — Payment events have their own job queue, run first — merged 2026-12-28 (PR #76, `99f6890`), manual test by the
  agent passed (slowest payment 9.5 s instead of 28 s). A new queue must be added to `WORKER_QUEUES` or it never runs.
- 5.7 — Official documents and bureau page example (CB-08, CB-01) — merged 2026-12-28 (PR #77, `30593fa`), manual test by the
  agent passed. Module `documents`, ADR-029. **Uploads are refused in production until the private R2 bucket exists**
  (`documentStorageProblem`). Recette gets a new volume `documents`, created by the deployment.
- (no task) — No content without a site; `/documents` alignment — merged 2026-12-28 (PR #80, `e2cbef1`), manual test by the
  agent passed. A super admin must choose a site before creating a page. Drafts saved earlier without a site are not repaired.
- 5.5, first PR — Membership: plans, joining, payment, status (CB-02, CB-03) — merged 2026-12-28 (PR #78, `a8cf84f`), manual
  test by the agent passed, on the simulator only. `docs/modules/membership.md`. « Adhésions ouvertes » is off by default;
  plans exist only in the local seed. Its review fixed a paid renewal wrongly marked « à rembourser ».
- 5.8b, first PR — Page counters and refusal button (DA-01) — merged 2026-12-28 (PR #79, `488e869`), manual test by the agent
  passed. Two tables outside Payload, no visitor data; 300 views counted per site and minute at most.
- (no task) — Status update — merged 2026-12-28 (PR #82, `e87257b`).
- 5.8b, second PR — Audience report in the admin, rounded figures (DA-01) — merged 2026-12-28 (PR #83, `fc30c78`), manual test by
  the agent passed. 5.8b complete.
- 5.5, second PR — Membership receipt, PDF and email (CB-02) — merged 2026-12-28 (PR #81, `b9c1d7c`), manual test by the agent
  passed. ADR-030. 5.5 complete.
- 5.6, part A — One-time donations without an account, off by default (CB-04) — merged 2026-12-28 (PR #84, `810ec45`), manual test by
  the agent passed on `a0c4c34`; the last commit (no donation in production without the legal details) is covered by integration
  tests only. ADR-031.
- 5.6, part B, and 5.8c — Donation receipt and email; memberships counted (CB-04, DA-01) — merged 2026-12-28 (PR #86, `d625b40`),
  manual test by the agent passed, including `/don` under production settings on the laptop. 5.6 and 5.8 complete.
- 7.1 — Company orders for public sessions, paid by card, off by default (AC-03) — merged 2026-12-28 (PR #89, `3dfc293`), manual test
  by the agent passed on the simulator (last seats wanted by three companies at once, late payment, cancelled session). ADR-032.
- 5.9a — Launch preparation, code side — merged 2026-12-28 (PR #88, `8ddc4de`), manual test by the agent passed. Content-Security-Policy
  on every page, access matrix test over every collection, editing locks closed to public accounts, both site addresses given
  to the worker (without them every membership receipt email would have failed), launch runbook and review.
- 8.1 — Courses, modules, lessons and private files, written in the admin (AC-13) — merged 2026-12-28 (PR #90, `1903726`), manual
  test by the agent passed. ADR-033. It also corrects the rollback of two older migrations.
- (launch review, R1) — One login per site instead of a cookie for all of `.upwilling.fr` — merged 2026-12-28 (PR #91, `6841cf7`), manual
  test by the agent passed on the three addresses. ADR-006, last update.
- (launch review, R2 and R4) — Production restore, and a public address for images — merged 2026-12-29 (PR #94, `e962dac`). Images tested by
  the agent in a browser; the restore by its smoke test only (session and CI). ADR-034, ADR-008 update.
- 7.2 — Promo codes, member and group prices on company orders (AC-10) — merged 2026-12-29 (PR #96, `39e4d26`), manual test by the agent
  passed (last use wanted by two companies at once, use given back, forged price, best reduction only). ADR-036.
- 8.2 — Who may follow an online course: personal links, dates, private files, invitations from paid orders, off by default (AC-03,
  AC-13) — merged 2026-12-29 (PR #97, `c85bca3`), manual test by the agent passed, also together with a promo code. ADR-035.
- (launch review) — One server folder everywhere, `/srv/upwilling`, and the right first-start order for production — merged 2026-12-29
  (PR #95, `6e0503c`). Scripts tested in a container; the launch order read against the agent's code, never run as a whole.
- 7.4 — Invoices and credit notes of company orders (AC-09) — merged 2026-12-29 (PR #99, `943ec72`), manual test by the agent passed.
  Specimens until the accountant validates them. ADR-037.
- 8.3 — Learner space: progress, resume, materials (AC-04) — merged 2026-12-29 (PR #100, `8c5cc3b`), manual test by the agent passed. ADR-038.
- 8.5 — Markdown import and export of the courses — merged 2026-12-29 (PR #101, `34ade41`), manual test by the agent passed. ADR-041.
- (receipts) — Thousands separator printed correctly — merged 2026-12-29 (PR #104, `4834eb7`).
- 8.4 — Trainer workflow, review before publication (AC-18 to AC-21) — merged 2026-12-29 (PR #103, `bdea99b`), manual test by the agent
  passed. ADR-039.
- 7.5 — Purchase funnel (DA-02) — merged 2026-12-29 (PR #102, `9d88ee8`), manual test by the agent passed. ADR-040.
- 8.6, part 1 — Trainer guide in French — merged 2026-12-29 (PR #106, `2ce50e4`), and the six confusing points it found in the course
  screens corrected (PR #107, `c041b29`), manual test by the agent passed.
- 7.3 — Orders by bank transfer, with a purchase order number (AC-08) — merged 2026-12-29 (PR #105, `ef38133`), manual test by the agent
  passed; its part in the purchase statistics was reviewed and tested by its session. ADR-042.
- 9.1 — Learning events and data retention (DA-03, DA-09) — merged 2026-12-29 (PR #108, `1839a9d`), manual test by the agent passed. ADR-043.
- 9.2 — Analytics database and its nightly copy (DA-07) — merged 2026-12-29 (PR #110, `064882a`), manual test by the agent passed: worker
  with and without it, wrong password, rights of both roles. ADR-044.
- (demonstration) — Sample content of both sites, one command, refused in production — merged 2026-12-29 (PR #113, `4fdf09d`), manual test
  by the agent passed. Runbook: `docs/runbooks/sample-content.md`.
- (tests) — Browser tests: exact message of a recorded transfer (PR #112), an address of its own for each test, because the suite logs in
  more often than the limit allows one address (PR #114, `tests/e2e/test.ts`).
- (recette check) — « 1er » in French dates, sample content command for the deploy agent (PR #115); a link stays inside its sentence in alerts.
- (PO video) — Script of 18 chapters, about 40 minutes (`docs/guides/video-po.md`, PR #116), and a trial of 29 seconds kept outside the
  repository.
- (recette and video checks) — Fixes found on the way: endless redirect of the admin for an account without a site (PR #118), French dates in
  the admin (PR #119), the buyer tells the participants the date and place (PR #120), message when the login has ended and « Heure » in
  the calendar (PR #121), « Envoyer un nouveau lien » can be ticked (PR #122) and clears once saved (PR #123).
- (PO video) — Recorded: real durations and corrected sentences in the script (PR #124).

## What exists now (so a new session does not have to rediscover it)
- pnpm 11 workspace + Turborepo: `apps/web` (Next.js 16.3.8, App Router, `src/`), `packages/config`
  (tsconfig/ESLint/Prettier presets; the base tsconfig allows `.ts` import extensions, Task 2.1a),
  `packages/design-system`. Asset rights: `assets/LICENSES.md`.
- Design tokens (Task 2.1a, `packages/design-system/README.md`): JSON sources in `tokens/` → `scripts/build-tokens.ts`
  (run by Node directly, type stripping) → `css/tokens.css` (`:root` non-color tokens + reduced-motion block + one
  `[data-brand]` block per brand: `--uw-palette-<palette>-<step>` and `--uw-color-<role>`) and
  `src/generated/tokens.ts` (`COLOR_ROLES`, `PALETTES`, `BRAND_TOKENS`, `CONTRAST_PAIRS`, `BASE_TOKENS`), plus
  `css/theme.css`, the Tailwind v4 theme (Task 2.1b, `src/tokens/tailwind-theme.ts`). Code: `src/color/` (OKLCH,
  palettes), `src/tokens/` (parse/validate, resolve roles, render). Exports: `@upwilling/design-system` (index),
  `/react`, `/tokens.css`, `/theme.css`, `/base.css`. Vitest projects `tokens` (node, 137 tests: stale-output
  check, contrast of every pair in both brands, Essai 2 propagation) and `react` (jsdom, 79 component tests).
- React components (Tasks 2.2a–2.2c): `packages/design-system/react/`, see the package README (table +
  conventions). A visually hidden label that follows text needs a real space text node before it (accessible
  names differ between jsdom and Chromium otherwise, found in 2.2a).
- Storybook (Task 2.3a): `packages/design-system/.storybook/` + `react/stories/`, brand toolbar, a11y and docs
  addons; `pnpm --filter @upwilling/design-system storybook` (port 6006) or `storybook:build` (Turbo, CI).
- Styling in `apps/web` (Tasks 2.1b, 2.2a): Tailwind 4.3.3 via PostCSS, `src/app/globals.css` (Tailwind + tokens +
  theme + base, `@source` on the components); CSS modules that read `--uw-*` tokens remain allowed. Design-token
  lint: `eslint.design-tokens.mjs` (shared rules from `packages/config`) and `stylelint.config.mjs`.
- `apps/web/src/modules/content/` (Task 1.2): `UNDER_CONSTRUCTION` per tenant (French copy, logo, icons, OG image,
  `contactEmail: null` until the PO gives it), `UnderConstructionPage`, `buildSiteMetadata()` (title, description,
  icons, Open Graph, robots), `isIndexable()` = production **and** site host only. The proxy adds
  `X-Robots-Tag: noindex, nofollow` to every other response (Next 16 may stream the robots meta tag into `<body>`).
  Brand files: `apps/web/public/brands/<brand>/` (copied into the image).
- `apps/web/src/lib/`: `env.ts` (Zod, `getEnv()`; vars `DEPLOY_ENV`, `LOG_LEVEL`, `APP_ROLE`, `SITE`), `errors.ts` (`AppError`,
  `normalizeError`, `toErrorResponse`), `logger.ts` (pino, `getLogger()`), `redaction.ts`, `console-scrubbing.ts`,
  `request-id.ts`, `request-context.ts` (`getRequestId()`, `getRequestLogger()`), `http/route-handler.ts` (`withErrorHandling`).
- `apps/web/src/modules/core/` (public interface `index.ts`): host allowlist per `DEPLOY_ENV` and `resolveHost()`;
  `routing/route-rules.ts`: `roleFromEnv()`, `resolveRoute()` (role layer: which hosts; host-kind layer: which paths).
- `apps/web/src/proxy.ts`: request ID per request + plain-text 404 whenever `resolveRoute()` refuses (`/api/health` exempt).
- `apps/web/src/instrumentation{,.node}.ts`: env check at startup (exit 1 if invalid), console scrubbing, `onRequestError` logging.
- Routes: `/` (brand page per site, simple page on the admin host), `/api/health`, `/api/ready`, `/api/version`
  (commit baked into the image as `APP_VERSION`, "local" otherwise; public on site hosts, Task 1.5a),
  local-only `/api/dev/test-error` and `/dev/test-error`; `/dev/tokens` (local + recette, Task 2.1a) and
  `/dev/components` (local + recette, Task 2.2a), `/dev/site` (local + recette, Task 2.4b). Every `/dev/*`
  path is refused in production by the route rules;
  `error.tsx`, `global-error.tsx`, `not-found.tsx` (French).
- Tests (Task 0.5): Vitest 4.1.12 projects in `apps/web/vitest.config.ts`: `unit` (`src/**/*.test.ts`,
  `tests/factories/**/*.test.ts`, `tests/lint/**/*.test.ts`) and `integration` (`tests/integration/`, one
  placeholder until ADR-005); 240 tests.
  Env for tests: `DEPLOY_ENV=local`, `LOG_LEVEL=fatal`. Scripts in `apps/web`: `test:unit`, `test:integration`.
- E2E: Playwright 1.64.1, Chromium headless shell only, `apps/web/playwright.config.ts`, `tests/e2e/*.spec.ts` (35 tests;
  `components.spec.ts` uses `@axe-core/playwright`, `forms.spec.ts` covers the form components, `interactive.spec.ts`
  the accordion, tabs, dialog and breadcrumbs).
  Runs `next start --port 3100` (`DEPLOY_ENV=local`); Turbo `e2e` depends on `build`. Report + traces on failure.
- Test data: `apps/web/tests/factories/person.ts` (`buildPerson`), emails restricted to `example.test` / `example.com`.
- `infra/local/compose.yaml`: Mailpit v1.31.6 only (no database, ADR-005).
- Docker (Task 1.1b): `apps/web/Dockerfile` (build context = repo root, `.dockerignore`), base
  `node:24.22.0-trixie-slim` pinned by digest; Next.js `output: "standalone"` with `outputFileTracingRoot` = repo root.
  Runtime: user `node`, app files owned by root, `HEALTHCHECK` → `dist/healthcheck.cjs`, entrypoint
  `apps/web/docker/entrypoint.sh` (`APP_ROLE=worker` → `dist/worker.cjs`, else `server.js`). `ENV HOSTNAME=0.0.0.0`
  is required (Docker sets HOSTNAME to the container ID). Image ~400 MB as listed by Docker Desktop, app 49 MB.
- `pnpm build` in `apps/web` = `next build` + `scripts/bundle-entries.mjs` (esbuild → `dist/worker.cjs`,
  `dist/healthcheck.cjs`, CommonJS because pino calls `require()`).
- Worker placeholder: `src/jobs/worker.ts` (entry) + `worker-loop.ts` (`runWorkerLoop`, abortable); heartbeat file in
  `/tmp` every 10 s; SIGTERM → finishes the iteration, logs `worker stopped`, exit 0. Liveness logic:
  `src/lib/container-health.ts` (`checkContainerHealth`: HTTP `/api/health` for web/cms, heartbeat ≤ 60 s for worker).
- `infra/local/compose.roles.yaml` (project `upwilling-roles`): web-upwilling :3001, cms :3002, worker; `init`,
  `read_only` + tmpfs, memory limits, log rotation. `infra/local/smoke-roles.sh`: 29 checks, used locally and in CI.
  Runbook: `docs/runbooks/local-container-roles.md`. Measured idle RAM: web ~52 MiB, cms ~52 MiB, worker ~26 MiB.
- Server (Task 1.3): `infra/server/scripts/provision.sh` (idempotent steps, `--dry-run`, `--only`; SSH step last,
  with lockout guards), `verify.sh` (read-only PASS/WARN/FAIL + versions), `lib.sh`. Tested by
  `infra/server/test/test-in-container.sh` (privileged systemd container, Ubuntu 26.04 and 24.04, `--oci` mode with an
  Oracle-style `rules.v4` fixture; swap/time skipped; checks container egress through Oracle's FORWARD REJECT).
  Runbooks: `docs/runbooks/server-setup.md`, `docs/runbooks/cloudflare-dns.md`. Decisions: ADR-020.
  since PR #95 the layout is `/srv/upwilling/{agent,backup,recette,production,edge,backups}` (ADR-020 update).
- Server stacks (Task 1.4, ADR-023): `infra/server/compose.edge.yaml` (project `upwilling-edge`: Caddy 2.11.7, the only
  published port, 443 → 8443 inside, runs as the deploy uid, read-only; owns the internal networks
  `upwilling-edge-prod` / `upwilling-edge-recette`), `compose.base.yaml` (shared `app` and `postgres` definitions,
  used through `extends`), `compose.production.yaml` (`upwilling-prod`) and `compose.recette.yaml`
  (`upwilling-recette`): web-upwilling, web-careerboost, cms, worker, postgres 18.6 (uid 999, read-only, volume
  `/var/lib/postgresql`, database `app`). Web/cms join the edge network with aliases `prod-*` / `recette-*`.
  `infra/server/caddy/Caddyfile`: host routing (§5.2 + ADR-022 recette hosts), Cloudflare origin certificate +
  Authenticated Origin Pulls (client certificate required), strict SNI, security headers (no HSTS yet), basic auth on
  recette (not on `recette-hooks`), webhook-only hooks hosts, `www` → apex, catch-all 404, Cloudflare `trusted_proxies`.
  Env templates: `infra/server/.env.{edge,production,recette}.example`. Runbook: `docs/runbooks/compose-stacks.md`.
  Test: `infra/server/test/smoke-stacks.sh` (test project names, throwaway certificates in the git-ignored
  `infra/server/test/.work/`, requests from a `curlimages/curl` container). Measured idle RAM with the 1.4 image:
  web ~55–61 MiB, cms ~56–59 MiB, worker ~23 MiB, postgres ~39 MiB, caddy ~14 MiB.
- Deploys (Task 1.5b, ADR-024): `.github/workflows/promote.yml` (reusable: checks the commit's image exists, moves
  `ghcr.io/akramnemri/upwilling-web:<stack>` to it, in the GitHub environment named after the stack), called by
  `ci.yml` jobs `deploy-recette`/`deploy-production` and by `rollback.yml` (manual). Deploy agent:
  `infra/server/compose.deploy-agent.yaml` (`docker:29.9.1-cli`, Docker socket, read-only, state volume) +
  `deploy-agent/agent.sh` (POSIX sh; per stack: pull tag → revision label + digest → compose files from
  raw.githubusercontent.com at that commit → `up --wait` → `/api/ready` + `/api/version` checks → restore previous
  release on failure, remember the failed commit; keeps 2 releases). Edge networks are now `external` in every
  project (names overridable for tests), created by the agent / runbook. Runbook: `docs/runbooks/local-server.md`.
- Backups (Task 1.6a, ADR-026): `infra/server/compose.backup.yaml` (project `upwilling-backup`: service `backup`, loop;
  service `restore`, profile, one-off), image built on the server from `infra/server/backup/` (`Dockerfile`: the
  database's own Postgres digest + Debian `age` + rclone's static binary; `common.sh`, `backup.sh`, `restore.sh`).
  `pg_dump -Fc | age | rclone rcat`, 24 h interval with catch-up (poll 5 minutes), 35 days. Files
  `<stack>-<database>-<UTC time>.dump.age`. Postgres now starts with `cluster_name=recette|production`; `restore.sh`
  (`list`, `check`, `apply`) refuses any server not named `recette`, and restores through a scratch database.
  Test: `infra/server/test/smoke-backup.sh` (also in CI). Runbook: `docs/runbooks/backup-restore.md`. R2 facts and
  variables: `docs/integrations/r2.md` (no real R2 run yet).
- CI: `.github/workflows/ci.yml`, jobs `checks` (install, format, typecheck, lint, test, build, Storybook build, e2e), `visual` (Task 2.3b),
  `secret-scan` (gitleaks v8.30.1 Docker image, full history), `docker` (image build + `smoke-roles.sh` + `smoke-stacks.sh`, Tasks 1.1b/1.4),
  `shellcheck` (v0.11.0 image, every `*.sh`, Task 1.3), `image` (PRs: amd64 + arm64 native builds, `/api/version`
  check), `publish` + `publish-manifest` (pushes to develop/main, after every other job: GHCR, Task 1.5a),
  `deploy-recette` / `deploy-production` (Task 1.5b). The docker job also runs `smoke-deploy.sh`, `smoke-funnel.sh`
  and `smoke-backup.sh`.
  Actions and images pinned (ADR-018 "CI tooling"). The docker job bakes the commit in (`APP_VERSION`).
  Repository settings to apply by hand: `docs/runbooks/github-repository-settings.md`.
  A third check, **SonarCloud Code Analysis**, also runs on PRs: it comes from a GitHub App on the repository,
  not from this repo's files (not set up by the agent; confirm with the supervisor before relying on it). Its
  automatic analysis reads `.sonarcloud.properties` (Task 2.1a: generated token files out of duplication checks).

- Payload (Task 3.1a): `apps/web/src/payload.config.ts`; settings validated in `src/lib/payload-settings.ts`
  (placeholders during `next build` only); migrations in `src/migrations/`; generated `src/payload-types.ts` and
  `src/app/(payload)/admin/importMap.js` (never edit); seed `scripts/seed.ts` + `scripts/seed-data.ts` (local only);
  integration tests `tests/integration/payload.test.ts` (database `app_test`, rebuilt each run).

## Decisions since last milestone
- ADR-001…ADR-017 recorded from `docs/ai/01_ARCHITECTURE.md` §3 (see `docs/decisions/README.md`).
- ADR-005 — Database: **PostgreSQL, accepted** (supervisor, 2026-10-20; placeholder since 2026-10-18). Major 18
  (`postgres:18.6-trixie`); Payload compatibility with 18 is verified in Task 3.1 (fallback 17 before real data).
- ADR-018 — Pinned versions, accepted. Exact pins (no `^`). Notable: ESLint 9.39.5 (not 10: Next's bundled plugins stop at 9);
  pino 9.14.0 (the version Payload 3.91.0 pins); Zod 4.6.7; Vitest 4.1.12; Mailpit v1.31.6.
- ADR-019 — TypeScript strictness (proposed): `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`; re-check in Task 3.1.
- Task 0.3: minimal Vitest brought forward from Task 0.5 (supervisor-approved).
- Task 0.5: Chromium headless shell download approved (supervisor, 2026-10-18); placeholder integration test requested.
- Task 0.6: gitleaks runs from its official Docker image (pinned by digest), not `gitleaks-action`. No `.gitleaks.toml`:
  the full history scan found nothing. Turbo strict env mode was checked: `CI` reaches Playwright.
- Task 1.1 split into 1.1a (role/host routing, code) and 1.1b (Dockerfile, worker entry, compose override, CI image build);
  supervisor-approved 2026-10-18 with decisions D1–D4:
  D1 `APP_ROLE` unset = serve every role, allowed only with `DEPLOY_ENV=local` (startup exits otherwise);
  D2 deny by default: `web` serves only its `SITE` host, no `/admin`, `/api` only `/api/ready` (+ `/api/dev/*` locally);
     `cms` serves admin + hooks hosts, hooks host only `/api/webhooks/*`; path rules apply per host kind in every role;
  D3 base image `node:24.22.0-trixie-slim` pinned by digest (1.1b); D4 `esbuild@0.28.2` devDependency bundles the worker (1.1b).
- Task 1.1b: PR stacked on PR #9 (supervisor, 2026-10-19). E2E keeps `next start` (Next warns it "does not work"
  with standalone, but it does in 16.3.8): the standalone server cannot run natively on Windows (EPERM on pnpm
  symlinks), so the image is tested by the Docker smoke test instead. Next.js exits 143 after a graceful SIGTERM
  drain: expected, asserted by the smoke test.
- Task 1.2: brand colors kept at the 04 §2 values (the Career Boost logo sent 2026-10-19 matches them within ±8 per
  channel). Text green is `#2E7D34` (raw `#389840` is 3.7:1 on white). Contrast test lives in `apps/web` until the
  design-system package gets its own tests (Task 2.1). No dependency added. Contact details are never taken from
  personal profiles (the supervisor suggested LinkedIn; declined, CLAUDE.md personal-data rule).
- Task 1.3 (ADR-020, proposed): Ubuntu 26.04 LTS (24.04 accepted); users `<admin>` (key + password, sudo) and
  `deploy` (key, docker group, no sudo); SSH keys only, no root; ufw 22/80/443 and **only Caddy publishes ports**
  (Docker bypasses ufw; `verify.sh` fails on other public ports); fail2ban sshd; security updates daily, no auto
  reboot; Docker from its apt repo (key fingerprint checked), `daemon.json` log caps + `live-restore` +
  `no-new-privileges`; 2 GB swap; UTC; journal 500 MB. Deploy key restriction is due in Task 1.5.
- ADR-021 (accepted, test phase only): Oracle Cloud Always Free `VM.Standard.A1.Flex` 2 OCPU / 12 GB, EU home
  region, Ubuntu 26.04 aarch64. VCN security list = outer firewall (22/80/443); never ufw on Oracle images.
  Synthetic data only; move to a paid EU VPS **before accepting traffic**. The app image must be built for
  linux/arm64 (Task 1.5). Risk: idle reclamation (7 days < 20% CPU, network, memory) → upgrade to Pay As You Go.
- ADR-022 (accepted, test phase only): recette on first-level hosts of upwilling.fr (`recette`, `recette-careerboost`,
  `recette-admin`, `recette-hooks`, later `recette-stats`), host-only cookies only, no real users; hard switch to a
  separate recette domain before accepting traffic. Task 1.4 added these hosts (not `recette-stats`, which goes to
  Umami) to the `recette` allowlist and Caddy.
- ADR-023 (accepted 2026-10-20, Task 1.4): Cloudflare origin certificate + zone-level Authenticated Origin Pulls with our own
  CA (origin only reachable through Cloudflare, so Access cannot be bypassed); Caddy publishes 443 only (no port 80,
  no HTTP/3); separate edge compose project (supervisor-approved 2026-10-20); basic auth on every recette host
  except hooks, standing in for Cloudflare Access on `recette-admin` (supervisor, 2026-10-20). HSTS waits for launch.
- ADR-024 (accepted 2026-10-26, Task 1.5b): pull-based deploys. CI publishes, the
  promote workflow moves the stack's image tag (production behind the `production` environment's approval), the
  deploy agent on the server pulls and deploys by digest. Amends the SSH deploy of 03 §12. Kept for the VPS later
  unless a reason appears (no inbound SSH, no deploy key in GitHub).
- ADR-025 (accepted 2026-10-26, Task 1.5c): test-phase public access to recette through Tailscale Funnel (3 tagged devices →
  local ingress Caddy with Host rewrite to the ADR-022 hosts + basic auth); removed when the domain/server exist.
  Also records the agreed exception: the agent may run setup steps on the supervisor's laptop when asked, never on
  a real server, never entering a secret the human holds.
- ADR-027 (accepted 2026-12-10, server move): test phase on the client's development server, **recette only**,
  synthetic data only; same agent/backup/Funnel projects in `/srv/upwilling`; `provision.sh --shared-host`; data
  moved by a restore; same public names (laptop devices renamed `-laptop` at cutover); laptop = standby.
  Supersedes ADR-021.
- ADR-026 (proposed 2026-11-01, Task 1.6a): own Compose project, no Docker socket; public-key encryption with age, the
  private key off the server; interval with catch-up because the laptop is off at night; any rclone path as the
  destination (local folder in the test phase, amending ADR-008 for it, R2 by configuration); retention only after
  a successful round; restores into recette only, checked against the server's own `cluster_name`, through a scratch
  database.
- Task 2.1a (supervisor "Go 2.1a", 2026-11-09): Task 2.1 split into 2.1a (tokens) and 2.1b (Tailwind v4 + lint rule).
  No new dependency: OKLCH math written in the package (checked against the CSS Color 4 reference values);
  Vitest 4.1.12 and `@types/node` 24.19.2 (already pinned in the workspace) added as design-system dev dependencies.
  Generated files are committed (reviewable diffs, Essai 2 screenshots), Prettier ignores them, a test fails when
  stale. Hex output (what the contrast test measures is what the browser paints). Ladder step 600 = first step for
  text on light surfaces (both brand primaries land there). UpWilling's `support` maps to green to keep the variable
  defined (04 §2 lists none). Fluid sizes: linear from 360 px to 1280 px wide. `/dev/*` refused in production.
- Task 2.1b (supervisor "Go" on the plan, 2026-11-09): Tailwind gets the color **roles** only (palettes would allow
  uncontrolled contrast, e.g. `text-primary-400`; they stay CSS variables). Preflight is on (components in 2.2
  expect it). Lint also refuses raw font sizes and spacing in CSS (the golden rule, beyond the roadmap's "colors /
  arbitrary values"). Bracketed variants (`data-[state=open]:`) stay allowed; arbitrary breakpoints do not.
  Tailwind stays on 4.3.3 (ADR-018) although 4.3.5 exists; Stylelint 17.16.0, not the six-day-old 18.0.0.
- Task 2.2 split (supervisor "Go 2.2a" on the plan, 2026-11-09) into 2.2a / 2.2b / 2.2c (see the handoff). 2.2a
  decisions: components are Server Components (no client JavaScript); `next` is a peer of the design system
  (`Link` uses `next/link`); no `tailwind-merge`/`cva` (lookup tables + `cx`, `className` for placement only);
  built-in texts are required props (`newTabLabel`, `loadingLabel`, Spinner `label`); a loading `Button` is
  natively `disabled` + `aria-busy` (announcing pending forms is 2.2b's job); focus ring = outline (survives forced
  colors); Lucide icons pinned to a release at least two weeks old; jsdom 30 (not the 4-day-old 31).
- Task 2.2c (supervisor "Go" on the plan, 2026-11-10): native first. `<details>` for the accordion (keyboard and
  expanded state from the browser, no JavaScript, exclusive mode by `name`), `<dialog>` + `showModal()` for the
  dialog (top layer and inert page beat a JavaScript focus trap; `command`/`commandfor` are not in React 19.2's
  types and too recent for phones that cannot update), Radix only for Tabs (HTML has none). The Tabs wrapper turned
  out not to need `"use client"` (Radix's own files carry it); `Dialog` is the second Client Component of the
  design system. No `Toast` (WCAG 2.2.1, no flow needs it). Initial focus = the dialog's close button (first
  focusable); no backdrop-click close.
- Task 2.3a (supervisor "Go" on the plan, 2026-11-18): Storybook lives in the design-system package with
  `@storybook/nextjs-vite` (`next/link` as in the app), Tailwind via `@tailwindcss/vite` on the package's own entry.
  Pins = latest releases at least two weeks old (Storybook 10.6.5, not 10.6.6/10.6.7); Vite 8.3.4 = the copy Vitest
  already had. a11y addon in `todo` mode (panel only); failing on violations would need the Vitest addon or the
  test-runner, left for 2.3b if wanted. Browser-only states use play functions instead of new component props.
- Task 2.3b (supervisor "Go" on the plan, 2026-11-18): screenshots only in the pinned Playwright container (no
  local baselines: Windows fonts differ); baselines committed, approved by committing the CI artifact (no CI write
  access, no auto-commit). A manual `workflow_dispatch` update workflow was dropped: GitHub only dispatches workflows
  present on the default branch, and the failing job's artifact does the same job. Desktop width only for now.
- Task 2.4 split (supervisor "Go 2.4a" on the plan, 2026-11-18) into 2.4a (fonts) and 2.4b (header, footer, layout).
  2.4a: provisional Rubik + Nunito (04 §3; no PO font choice yet); `next/font/local` with committed files rather than
  `next/font/google` (no build depends on reaching Google); one variable file per family instead of 04 §3's "2 weights
  per family" (the tokens use four weights; approved with the plan); no italics; mono stays a system stack.
- Task 2.4b (supervisor "Go 2.4b", 2026-11-18, plan approved with 2.4's): disclosure navigation, not a modal
  dialog (the WAI-ARIA pattern for site menus; no focus trap needed); one `nav` whose list is hidden behind the
  button below `md` and shown in the row from `md` (no duplicated links). Nav and footer links are not underlined
  (context makes them links), unlike `Link`. The layout is a component, not a route-group layout yet: `/` stays the
  under-construction page, and the M5 public route group will use `SiteLayout`. Logo images are decorative inside a
  link named "<site>, accueil" (the visible name is part of it, WCAG 2.5.3).
- Smoke tests: no `| grep -q` under `pipefail` (2026-11-01). `-q` exits at the first match, the writer then fails on the
  closed pipe, and `pipefail` turns the match into a miss: reproduced 5 out of 5 times, and it failed a `develop` run.
  Use `| grep ... >/dev/null`, which reads to the end. Each of the five smoke tests says so below its `set` line.
- Database: Oracle Database 11g (mentioned 2026-10-20) is not usable; PostgreSQL was confirmed instead.
- Route rules match a canonical path (percent-decoded, lowercased, repeated slashes collapsed); malformed encoding and
  `.`/`..` segments are refused.
- Host allowlist: `www.*` and bare `localhost` are refused (404) by the app; Caddy redirects `www` (Task 1.4).
  Only the `Host` header is used, never `X-Forwarded-Host`.
- Invalid environment → the server prints the problems and **exits with code 1** (Next.js alone would keep listening).
- `/api/health` bypasses the host and role rules (Docker healthcheck uses Host: localhost); nothing else does.
  The request ID is always generated by the proxy (client value overwritten).
- Secrets are scrubbed from log keys, free-text messages, error messages/stacks and Next.js's own `console.error` output.
- `apps/web/AGENTS.md` and `apps/web/CLAUDE.md`, regenerated by `next dev`, stay git-ignored (supervisor decision).
- GitHub default branch is `develop` (supervisor-approved). `main` received Task 0.1 via PR #2 by mistake; content identical
  to `develop`, left as is, reconciled at the first `develop → main` promotion.
- Source PDFs live in `docs/sources/` and are **out of git** (`.gitignore`): the repository is public.
- ADR-030 — Payment receipts (5.5): one yearly series for the association (`CB-2026-0001`), a stored PDF that never changes, attached
  to the order; not a tax receipt. Provisional, for the PO and the accountant.
- ADR-031 — Donations **without an account** (supervisor, 2026-12-28). Monthly donations are out of 5.6: a separate, later task.
- ADR-032 — Company orders (7.1): buyer's account required, 20 seats and 60 minutes at most, all the seats or none; refunds by hand in
  Stripe. Provisional.
- ADR-033 — Online courses (8.1): a course is published as a whole; trainers write drafts of their own courses only.
- ADR-034 — Production restore: the old database is renamed, not deleted; up to 24 h of data can be lost. Provisional.
- ADR-035 — Access to courses (8.2): made for an address, opened by a personal link; 12 months after the session for an order. Provisional.
- ADR-036 — Pricing (7.2): the best reduction alone, per person, 90 % at most. Provisional.
- ADR-037 to ADR-044, all provisional: invoices (7.4), learner progress (8.3), course review (8.4), purchase funnel (7.5), Markdown (8.5),
  transfers (7.3), learning events and retention (9.1), analytics database (9.2). Next free: 045.
- Managers of the academy create trainers and assign their courses (8.4; ADR-006 and ADR-033 amended).
- An empty module blocks the submission and the publication of a course (PR #107, provisional).
- No `loading.tsx` above the lesson page (8.3) nor on the order form (7.5): pages only prefetched would be counted as opened.
- Tests that publish a trainer's course must submit it first and send `reviewRound` (8.4). A new lesson block needs its Markdown form (8.5).
- The worker has a new volume, `course-exports` (`COURSE_EXPORTS_DIR`, 8.5): it reaches recette and production with their compose files.
- Payments, memberships and donations alike, are refused in production until the association's name, address and registration
  number are entered.

## Working agreements
- The coordinating session squash-merges into `develop` (see the handoff), always with `--match-head-commit`, then checks
  CI on `develop`. The supervisor alone promotes to `main` and approves production.
- PR titles become the squash commit subject: use conventional commits with the task number.
- Each task is verified from a **fresh clone** with `pnpm install --frozen-lockfile` before the PR is opened.
  **Delete the clone right after** (disk space is tight, see below); never leave clones in the scratchpad.

## Deferred database work (PostgreSQL now confirmed, ADR-005) — Task 3.1a / 3.1b
- Done in 3.1a: local Postgres container (Task 0.3), database-backed integration tests (Task 0.5), CI service
  container and migration check (Task 0.6).
- Done in 3.1b: readiness database check, "stop the DB, ready fails" in `smoke-stacks.sh` (Task 0.4); role `app`
  and `DATABASE_URL` on the servers (Task 1.4); restores owned by `app` and the pre-migration backup (Task 1.6a).
- Still open: a read-only backup role (backups run as the superuser), deferred by the supervisor on 2026-11-25.

## Open issues / risks
- Provisional until the PO or a lawyer answers (5.4, 6.1–6.3): forms kept 12 months, privacy notice (placeholder), volunteer
  lists, page copy; training fields, themes, levels and the VAT wording (placeholder). **None may go live as is.**
- **The legal pages are templates with visible « [À compléter] » gaps** (5.2). No production home page before the real details
  and the validated texts are in.
- **Uploaded images in production** need the public R2 bucket and its domain, `media.upwilling.fr` (`MEDIA_PUBLIC_URL`, PR #94).
- **Production has no storage for course files:** the switch « Cours en ligne » must stay off there until a private bucket exists (8.2).
- Browser tests: two logins of one account at the same instant lose a session (Payload), and `page.request` must send
  `Sec-Fetch-Site: same-origin` for the login cookie to count.
- The worker needs `SITE_URL_UPWILLING` since 6.2 and the sites read an optional `OTHER_SITE_URL` since 5.3: the compose files
  set both.
- After an edit, the first request of each page or sitemap still gets the previous version, the next one the new version: this
  is the `"max"` revalidation profile chosen in Task 3.5b, not a bug.
- `secret-scan` reads the history of every remote branch: a key-shaped test string pushed on one branch fails CI on all of them,
  even after a later fix. Never write synthetic keys that match a real format (PR #70 was closed for that reason).
- Data export and anonymisation of form messages exist as services, without an admin screen.
- The worker takes 5 jobs per pass, then waits 10 seconds: a burst of payments can take half a minute to apply. A fix is asked
  for in 5.5.
- Several merges close together: only the last CI run on `develop` completes, the earlier ones are cancelled.
- Brand colors, role mapping, status colors and the neutral (slate) are provisional (TR-01b, PO's M2 design review).
  The academy primary passes 4.5:1 on `surface-muted` by a small margin (4.51): a darker muted surface moves it to
  step 700 automatically. Fonts (Rubik, Nunito, Task 2.4a) are provisional too.
- The design-token lint covers `apps/web` and `packages/design-system/react`; the token sources and generator of
  the design system define raw values by design. Stylelint runs in `apps/web` only (the design system's CSS is
  generated, plus the hand-written `base.css`).
- Icon-only buttons are not supported yet (a `Button` needs text); add a labelled variant when a design needs one.
- SonarCloud on PR #24 (quality gate passed) left 8 minor findings, kept on purpose after the manual test:
  3× "use `String.raw`" in `packages/config/eslint/design-tokens.mjs` (style; tidy when the file next changes),
  4× `!important` in the reduced-motion reset of `css/base.css` (needed: a reset must beat every utility), 1× "use
  `<output>` instead of `role="status"`" on `Spinner` (both are announced; `<output>` is meant for form results).
  Supervisor (optional): mark the last two groups "Accepted" in SonarCloud.
- **Backups are not off-site in the test phase** (ADR-026): they would not survive losing the laptop. R2 or another
  off-site destination, and a second holder of the private key, are mandatory before any real data.
- Nothing alerts on a failing backup yet: only an `unhealthy` container and its log (ADR-026).
- Production deploys by approval and the `production` image tag have never existed live (Essai 1 report). First run:
  after the promotion, ideally on the real server.
- Backups start with the stack: on 2026-11-05 the first attempt hit PostgreSQL still starting and logged `FAILED`; the
  retry 5 minutes later succeeded. Minor: a wait for the database before the first attempt would avoid the alarm.
- Real R2 and the arm64 build of the backup image have never run: no account, no arm64 emulation locally, and CI
  builds that image on amd64 only. Run both when the Oracle VM or an R2 account exists.
- `provision.sh`, `verify.sh` (and the `in_box` lines of `test-in-container.sh`) still pipe into `grep -q` under
  `pipefail`, deliberately not changed with the smoke tests: their readers get small one-shot outputs, no failure was
  seen, and they run as root on servers. Change them when those scripts are next run on a real server, with their
  container test.
- Task 3.1: verify Payload against PostgreSQL 18 (ADR-005); fall back to 17 before real data if needed.
- The server stacks have never run on a real server or on arm64; the first real start is the deferred 1.4 manual step.
- Node 26 becomes LTS on 2026-10-28; we stay on 24 until Payload builds with 26 (ADR-018).
- First `pnpm lint` after a fresh install can take minutes on Windows (antivirus); later runs ~25 s. Watch it in CI.
- Free-text scrubbing is best-effort (patterns); the rule stays "structured fields, never interpolate personal data".
- Client-side-only errors are not reported to the server yet (Sentry, Task 1.6).
- `next start` + standalone prints a warning in e2e; if a later Next.js version really stops supporting it, e2e must
  move to the Docker image or run on Linux only.
- No ISR/data-cache writes exist yet; when they do (M3+), check they stay inside `.next/cache` (tmpfs, read-only image).
- Disk space: the supervisor freed space on 2026-10-19 (~79 GB free). Still keep one local image tag only, and ask
  before `docker builder prune` (it removes other projects' build cache too).

## Waiting on human / PO
- PO, **before memberships open** (5.5): the nine questions of PR #78, above all plans and amounts, who refunds and how, the
  privacy text and the right of withdrawal. For the receipt (PR #81): numbers restarting each year, kept 10 years, and payments
  refused in production while the association's name, address or registration number is empty.
- PO (5.6, receipt): its wording, « Donateur non identifié » as payer, the receipt of a refunded donation (kept today), renewals
  counted apart or not (today: no).
- PO, **before donations open** (5.6): amounts (10, 20, 50, 100 €; 5 to 1,000 €), refunds, the form's privacy text, who looks at
  payments still undecided after 30 days. Lawyer: must a public appeal for donations be declared? May the association issue tax
  receipts (today: no)? Supervisor, with the real Stripe account: its fraud settings (Radar) against card testing.
- PO (5.7): who may see private documents, the five categories, which documents must be online at launch (the private R2 bucket
  is then needed first), which bureau members appear, with their agreement, and with photos or not.
- PO (5.8b): the final texts of the refusal button, 13 months of retention, and that the browser's name may be read in memory to
  leave out robots (line S3b of the CNIL self-assessment).
- Supervisor: a Stripe account, in test mode at first: nothing has ever run against the real Stripe. To check there: whether a
  payment page closed by us is announced as `expired` (`docs/integrations/stripe.md`).
- PO, accountant, **before promo codes open** (7.2): the eight questions of PR #96, above all the real rates and the legal basis of the
  membership check between the association and the academy.
- PO, lawyer, **before online courses open** (8.2): the seven questions of PR #97, above all how long an access lasts and whether we may write
  to participants whose address came from their company.
- Supervisor, before Career Boost opens (launch review): the public R2 bucket, its domain and token (R2), trying the restore once
  (R4, `restore-production.md` §0), Cloudflare Access in front of the admin (R6). The login cookie (R1) is settled: one login per site.
- Supervisor, on recette: give existing trainer accounts the academy as their site, or they see no course (8.1).
- PO, accountant, **before transfers open** (7.3): the twelve questions of PR #105, and the academy's bank account in « Réglages de vente ».
- PO, accountant, **before invoices are real** (7.4): read one specimen invoice and one specimen credit note.
- PO, lawyer (9.1): the seven questions of `docs/analytics/retention.md`. Two deletions stay switched off until then. The privacy notice should
  mention the progress in the lessons (8.3).
- PO, supervisor (7.5): with few orders, a session, a number of seats and a day can recognise one. To settle before M9 copies the events.
- PO (8.4, 8.6): the provisional choices of PR #103 and the points marked ⏳ in `docs/guides/trainer.md`, then the pilot course.
- Supervisor, in production (8.4): each new trainer's address must also be allowed in Cloudflare Access.
- PO, accountant, lawyer, **before company orders open** (7.1): the nine questions of PR #89, above all VAT, refunds, limits, and whether a
  sole trader paying for their own training is a company. With the real Stripe account: cards only, and resuming an open page.
- PO (8.1): publish a whole course or lesson by lesson; may editors see courses; may managers assign trainers; video providers.
- PO: validated legal texts and the logo files for the sharing images (5.2); the questions in `docs/sessions.md` (6.2) and
  `docs/requests.md` (6.3); the academy's terms of sale, disability contact and results indicators (6.4, brief 12, 22, 23).
- PO, accountant, lawyer: the questions in `docs/phase0/po-legal-brief.md` (VAT, invoice wording, payment by individuals,
  Stripe accounts). The accountant should also say whether the company must already be able to receive e-invoices.
- PO: the decision session on `docs/phase0/synthesis.md`. Supervisor: the roadmap changes proposed there.
- A non-developer: a timed "create a lesson without help" (Essai 5).
- PO: one real lesson file for the Markdown import, and the provisional choices listed in `docs/phase0/essai-5.md`.
- PO (M2 design review, Task 2.5): the generated role colors, which changed the brand pages slightly in Task 2.1a
  (academy green `#2E7D34` → `#1E832B`, association blue `#0070D8` → `#006BCF`, body text `#16233A` → `#1C2128`,
  muted text `#4B5563` → `#636E7F`); confirm the brand colors with the vector logo files (TR-01b).
- PO (M2 design review, Task 2.5): confirm or replace the fonts (Rubik for titles, Nunito for text, Task 2.4a).
- Supervisor: **apply branch protection** to `develop` and `main` (`docs/runbooks/github-repository-settings.md`):
  none exists today, so a direct push or a merge with failing CI would not be stopped.
- PO: read `docs/phase0/essai-1.md` (Essai 1's answers for the Phase 0 decision session, Task 4.3).
- Supervisor: copy `%USERPROFILE%\upwilling-backup-key\age-key.txt` into your password manager (the agent cannot, and
  must not read it), and never paste it in the chat. Until then the only copy is on the same laptop as the backups.
  Confirm or amend ADR-026.
- PO: confirm the 35-day retention (TR-08). Before the first restore of real data into recette: decide whether and
  how that is allowed (ADR-026).
- Supervisor (when wanted): whether the R2 checkout asks for a card; the Sentry organization, EU, for Task 1.6b.
- PO: the legal details shown in each site's footer (01 §6: name, legal form, address, SIRET; for the academy
  also the training declaration number). They are entered in the admin since 5.2; until then the footer shows a gap.
- PO: public contact address for each site (organization mailbox, e.g. a `contact@` address); academy logo files
  (SVG, + favicon); vector source of the Career Boost logo; validation of the French copy in
  `apps/web/src/modules/content/under-construction.ts`. **Before go-live** the two `contactEmail: null` must be filled.
- **Postponed (2026-12-28)** — Client / machine owner (ADR-027): bring the development server back online in Tailscale and **disable its key
  expiry** (on 2026-12-10 the console showed it offline, key expired); say whether the supervisor has `sudo` there.
- Supervisor (ADR-027): run `docs/runbooks/dev-server.md` §1–§9 once the machine is available, sending the agent the
  outputs of §2 and §3 (`verify.sh --shared-host`); then §10's checklist before stopping the laptop's agent.
- Human (later, when the domain exists): apply the Cloudflare zone settings (`docs/runbooks/cloudflare-dns.md` §1);
  records come with Tasks 1.4/1.5/5.9/9.5. Confirm or amend ADR-020.
- Human (when the server exists): Task 1.4's manual step, `docs/runbooks/compose-stacks.md` (origin certificate,
  Authenticated Origin Pulls, `.env` files, start edge + recette, recette DNS records, checks).
- Supervisor (optional): in SonarCloud, mark docker:S6471 on `infra/server/test/Dockerfile` as "Safe"; PR #12 was
  merged without it, so the finding stays open on `develop` until then.
- Supervisor: add the `docker` and `shellcheck` checks to both rulesets (`docs/runbooks/github-repository-settings.md` §3).
- Supervisor: GitHub auto-merge is disabled in the repository settings (an attempt on PR #10 was refused); enable it
  only if you want the agent to use it.
- Supervisor: confirm ADR-019.
- Human, **before the next production deploy** (Task 3.4e): create a Cloudflare Turnstile widget for `upwilling.fr`
  and `careerboost.upwilling.fr` and put `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` in the production `.env`
  (production sites refuse to start without them). Optional for recette (runbook `local-server.md` §3).
- Supervisor / PO: privacy notice wording about Cloudflare Turnstile on the sign-up form (legal content).
- PO items listed in `docs/ai/01_ARCHITECTURE.md` §17 (shared accounts, brand files, …). Recette domain: postponed
  until accepting traffic (ADR-022).

## Supervisor's machine (Windows 11) — notes for the agent
- Node.js 24.22.3 (winget package `OpenJS.NodeJS.24`, upgraded 2026-11-25; `OpenJS.NodeJS.LTS` would jump to 26), pnpm 11.28.6 via Corepack (`corepack enable pnpm` was run as admin), GitHub CLI 2.102.0
  (logged in as `akramnemri`), Docker Desktop (may need to be started).
- In the agent's Git Bash, prepend `/c/Program Files/nodejs` and `/c/Program Files/GitHub CLI` to `PATH`
  (the shell may predate these installs), and set `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`.
- Installed for this project outside the repo: Chrome Headless Shell 156 (`%LOCALAPPDATA%\ms-playwright\chromium_headless_shell-1248`),
  gitleaks image `ghcr.io/gitleaks/gitleaks:v8.30.1`. Docker Desktop also runs other projects' containers (Kubernetes,
  Elasticsearch/Kibana, MySQL): never stop, prune or remove anything that is not this project's.
- Large `docker`/Windows disk checks are slow here (antivirus): scan targeted folders, not the whole drive.

## Next step (exact)
1. No build task is left that needs neither the PO, the server nor a lawyer. Left of the exit checks of M6 to M8 on recette:
   payments (Stripe test key, by the supervisor) and transfers (bank details). Then the recording of the PO video, once its style is chosen.
2. The launch (5.9): supervisor and PO, with the runbook and the review.
3. Decision session with the PO when available. The server move (`docs/runbooks/dev-server.md`) resumes when the machine
   is available.
4. Supervisor: move `C:\upwilling-server\recette\first-admin-login.txt` into the password manager, then delete it.
5. In parallel, **PO design review** on recette (`/dev/demo` on both addresses), feedback and decisions written into
   `docs/phase0/essai-2.md`. [PO] — the agent does not run it. Then the supervisor closes M2 (or opens follow-up
   tasks from the review).
6. Still waiting on the human: branch protection, the backup key copy into the password manager (needed for the
   restore in `dev-server.md` §8), the Sentry organization (see "Waiting on human").

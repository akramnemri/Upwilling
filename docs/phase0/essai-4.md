# Essai 4 — Two sites in one Payload application

- Phase 0, Essai 4 (*Phase 0 — Analyse et décision*, §4). Roadmap milestone M3, Task 3.6. Written 2026-12-10, on
  `develop` = `49e7b21`.
- **Result: conclusive for its success criterion.** No content of one site could be read or changed from the other
  without an explicit right, in the automated isolation matrix (every role, every operation, both directions) or in
  the manual tests on recette. A Career Boost volunteer edits Career Boost only; accounts are shared by both sites.
- **Recommendation: confirm one application for both sites (ADR-002)**, with the limits below. The fallback (two
  apps in the monorepo) is not needed. Confirming is the PO's decision, at the Phase 0 decision session (Task 4.3).
- VLAB is out of scope (ADR-015).

## The four questions

| Question (source, §4) | Answer | Evidence |
|---|---|---|
| Does Payload's multi-tenant plugin separate the two sites' content correctly? | **Yes, for the admin and its API**, with the official plugin (`@payloadcms/plugin-multi-tenant`, same version as Payload). Each site's staff read, create, edit and delete only their own site's pages and settings, and cannot move a page to the other site. **The public sites do not rely on the plugin**: the plugin only narrows logged-in users, so every public read filters by the site resolved from the request host. | Task 3.2, ADR-002 update; `tests/integration/tenancy.test.ts` |
| Do the site shown and its brand follow the domain name? | **Yes.** A static host → site map decides everything; an unknown host answers 404. The same address (`/a-propos`) shows each site's own page and brand on its own host; the admin host serves no site page. The tenant is never taken from the URL, a form or a client value. | Tasks 1.1a, 1.2, 3.2; `tests/e2e/hosts.spec.ts`, `brand-pages.spec.ts`, `pages.spec.ts` |
| Can an association volunteer get rights on Career Boost only? | **Yes.** The `staff` role plus one site row (`editor` or `manager`) on the account. The Career Boost volunteer (editor) edits Career Boost pages, cannot delete them or change the site settings, and sees nothing of the academy: only Career Boost in its list of sites, no academy page, page version or settings. Only a super admin grants roles and sites. | Task 3.3, ADR-006 update; `tenancy.test.ts` « Career Boost volunteer (editor) » |
| Do visitor accounts stay common to both sites? | **Yes.** One `users` collection; one session cookie valid on both sites (its domain is `.upwilling.fr` in production); logout ends it everywhere. A sign-up on either site creates the same account. Whether the two legal entities may share accounts is still a **PO/legal decision** (ADR-006: the default is shared credentials and basic profile only). | Task 3.4b, ADR-006 update; `tests/integration/accounts.test.ts` « login and session » |

## Success criterion: proof

« Aucun contenu d'un site visible ou modifiable depuis l'autre sans droit explicite. »

- **Automated isolation matrix** (`tests/integration/tenancy.test.ts`, run in CI on every change). For each site's
  staff: own pages and settings only, nothing of the other site by id, no create / update / delete / move into the
  other site, the other site's documents unchanged afterwards. For visitors: no writes, never a draft. Plus the role
  matrix (super admin, manager, editor, trainer, public account, visitor) and admin access per role.
- **Re-run for this report** on 2026-12-10, locally on `49e7b21` against PostgreSQL 18: `tenancy`, `accounts` and
  `features` integration suites, **71 tests, 71 passed**. CI on `develop` for `49e7b21` (run 48599082091): every
  job green, including integration and e2e.
- **Manual tests on recette**, all passed: 3.2 (each site's page on its own host, the volunteer's admin, 2026-12-02),
  3.3 (every seed role in the admin, 2026-12-07), 3.4b (one account and one session on both sites, logout
  everywhere, `/compte` refused on the admin host, 2026-12-08), 3.5c (per-site switches: switching one off on
  UpWilling did not touch Career Boost, 2026-12-10).

## Limits met

| Limit | Effect | How it is handled |
|---|---|---|
| The plugin narrows **logged-in users only**. | A visitor query through Payload is not limited to a site by the plugin. | Public pages read through `content` and `core` services that always filter by the host's site (`findTenantId`); integration tests cover them. Keep this rule for every new public read. |
| The plugin's site field is **required by validation only**; the database column is nullable. | Code that writes with the database adapter directly could store a document with no site. | All writes go through Payload (Local API or admin); none use raw SQL. A `NOT NULL` constraint can be added in a migration if needed. |
| **Published content is readable through the admin host's REST API** (`read: anyone` on pages and settings). | Anyone can list both sites' published pages and settings from one address. | By design: that content is public. Drafts and tenant-specific data (orders, memberships, donations) must never be `read: anyone`. |
| **Media are shared** by both sites (not tenant-scoped yet). | Staff of one site can see and edit the other site's images. | Supervisor's choice until the page builder (Task 5.1), which decides per-site or shared media. |
| **Plugin bug** in 3.93.0: the one-document-per-site view sent users back to the dashboard. | « Réglages des sites » could not be opened. | Worked around, then fixed by the move to Payload 3.94.2 (ADR-002 update, ADR-018). Upgrades need a manual check of the admin. |
| **Unclear admin message** when a site's settings are created twice: « Le champ suivant n'est pas valide : tenant ». | Seen on recette (Task 3.5c test): the first save had worked, extra saves of the open create form were refused by the one-per-site rule. | Proposed follow-up (below). |
| The Local API **bypasses access control by default**. | A service written without `overrideAccess: false` would ignore the rules. | Coding rule (CLAUDE.md, 01_ARCHITECTURE.md §8); code that runs as the system documents why. |
| **Shared accounts across two legal entities** are not settled legally. | The sign-up text and privacy notices may need to change. | PO/legal decision pending (ADR-006); the code keeps tenant-specific data per site. |

None of these needs custom tenancy code or a second application. Nothing in M3 required a rule the plugin cannot
express: per-site levels (`editor` / `manager`) sit on the plugin's own site list, and the cases it does not cover
(visitors, trainers, public accounts) use its documented `accessResultOverride` hook.

## Effort compared with the 2-day cap

The cap is for one human developer working on Essai 4 alone. M3 did more than Essai 4 (jobs, email, password reset,
rate limits, anti-bot, cache revalidation, kill switches), and nobody measured developer-days, so the cap cannot be
compared directly. For reference, the tasks that answer Essai 4's questions took these calendar spans, with an AI
agent implementing and the supervisor reviewing every step:

- Payload installed and running on recette (3.1a, 3.1b): 2026-11-25 → 2026-11-26 (PRs #39, #40).
- Tenants and per-site content (3.2), with the Payload upgrade that fixed the plugin bug: 2026-12-02 (PRs #41, #42).
- Roles, including the volunteer's rights (3.3): 2026-12-03 → 2026-12-07 (PR #44).
- Public accounts shared by both sites (3.4b): 2026-12-07 → 2026-12-08 (PR #46).

## Follow-ups (not done here)

1. **Clear French message for a duplicate site settings document** (small task): when a site already has settings,
   say so in French in the admin instead of « tenant » being invalid.
2. **Decide per-site or shared media** with the page builder (Task 5.1, already planned).
3. **PO/legal decision on shared accounts** between the academy and the association (ADR-006, already listed for
   the decision session).

## Proposal: M3 exit

M3's exit criteria (05_ROADMAP.md) are met: no content of one site visible or editable from the other without
explicit rights; a volunteer can edit Career Boost only; accounts are common to both sites. Every M3 task is merged
and its manual test passed, except 3.5a's worker stop/start part, which the supervisor skipped (STATUS). The
supervisor decides whether to close M3.

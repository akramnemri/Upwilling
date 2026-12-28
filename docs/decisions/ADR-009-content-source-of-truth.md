# ADR-009 — Content source of truth is Payload, with Markdown import and export

- Status: Accepted
- Date: 2026-10-18
- Source: `docs/ai/01_ARCHITECTURE.md` §3, §12; Phase 0 Q3

## Context

Trainers are not developers and need draft → review → publish with comments and version history
(AC-19, AC-20, AC-21). The PO needs all content editable without a developer (TR-14).
Phase 0 Q3 raised the concern of content portability.

## Decision

- All content, including course content, is stored in Payload as structured blocks (Lexical rich text with
  a whitelist of features and custom blocks; no raw HTML).
- Versions and drafts are enabled on every editorial collection.
- A Markdown import tool converts existing material into Lexical.
- A scheduled job exports published content (Markdown + front-matter + asset manifest) to R2.

## Consequences

- Editors get a real editorial workflow; developers are not in the publishing loop.
- Portability is guaranteed by the export, not by storing content in Git.
- Lexical ↔ Markdown utilities must be verified in Payload's docs before implementation (M8).

## Revisit when

No foreseen trigger.

## Update 2026-12-28 — Task 5.1: page builder (provisional, PO unavailable)

- **Blocks**: `pages.layout` holds eleven blocks, one per static section pattern of the design system, localized as a
  whole list (ADR-014). The older `content` rich text is kept and shown before the blocks.
- **Storage**: `blocksAsJSON: true` on the Postgres adapter: a page's blocks are one `jsonb` column instead of about
  sixty tables. Adding or changing a block needs no migration, and versions stay small. It is a **global** option: it
  applies to every `blocks` field of the application. Cost: no SQL filter on a field inside a block, and no database
  link from a block to its image (a deleted image leaves the page without it). Turning it off later needs a data
  migration.
- **Home page**: the page whose address is `accueil`, shown at `/`; without one, "under construction". The unique index
  on site and address already guarantees a single one.
- **Reserved addresses** are checked when a page is published (`content/page-rules.ts`); a test fails when a new route
  folder is not listed there.
- **Preview**: `/apercu/<id>` on the **admin host only**, read with the logged-in user's own rights. No preview token and
  no Next.js draft mode: the containers that serve the public never render a draft. Anyone without the right gets the
  same "not found". Payload's live preview shows it in a frame and refreshes it after each autosave
  (`@payloadcms/live-preview-react@3.94.2`, the official component).

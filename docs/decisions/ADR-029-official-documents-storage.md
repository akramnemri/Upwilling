# ADR-029 — Official documents: a private folder, checked at every download, never cached

- Status: Accepted for local and recette; production waits for the private bucket (amends ADR-008)
- Date: 2026-12-28
- Source: roadmap Task 5.7 (CB-08), `docs/ai/01_ARCHITECTURE.md` §9
- Checked against Payload 3.94.2 (upload documentation and installed source)

## Context

The association publishes some documents and keeps others private; one may change from public to private. A private
document must not be reachable by its address, the API, a list, the sitemap or a cache. The R2 private bucket of
ADR-008 does not exist (no Cloudflare account).

Public media cannot hold them. Their read rule is « everyone » for files, and Payload then sends any file of the folder
**without looking in the database**: a private file there would be public to anyone who knows or guesses its name.

## Decision

1. **A collection and a folder of their own.** `documents`, files in `DOCUMENTS_DIR`. The application refuses to start
   Payload when that folder is inside `MEDIA_DIR`. On recette it is the volume `documents`: writable by `cms`, read-only for
   `web-careerboost`, absent from `web-upwilling`.
2. **Private by default**, one checkbox « Visible sur le site ». No drafts and no versions, so no old title or file remains.
3. **One public address, `/documents/<id>`**, on the association's site only. Each download is checked in the database as
   a visitor, whoever is logged in. Private and unknown both answer 404. Payload's own address (`/api/documents/file/…`)
   exists on the admin host only, behind the collection's access rules; the sites refuse it (deny by default, core
   `resolveRoute`).
4. **Nothing is cached.** Files answer `Cache-Control: private, no-store` (Cloudflare caches `.pdf` files by default) and
   `X-Robots-Tag: noindex, noarchive`. The list is read from the database at each view, unlike pages and news: their cache
   is refreshed by a job, so a title could stay visible for up to an hour with the worker stopped. No revalidation hook.
5. **PDF only, 8 MB at most.** Name, first bytes (ours) and end of file (Payload's) are checked; the type sent by the
   browser is ignored. The server never downloads a file from an address (`pasteURL: false`).
6. **Production refuses uploads** with a clear message until the private bucket exists: the container's disk is lost at
   each deployment.

## Alternatives

- **Files in PostgreSQL:** no volume, and backed up with the data; but Payload has no such storage, and it would move
  away from ADR-008 for a temporary need.
- **Signed URLs (ADR-008):** need the bucket. A signed address also works until it expires, even if the document became
  private meanwhile; to weigh against the present check when the bucket arrives.

## Consequences

- A view of the list costs one small query, and a download passes through the web container. Fine for a few dozen files.
- A person who downloaded a public document keeps it: making it private cannot take it back. The admin says so.
- Recette's volume is not backed up (synthetic data), like the media one.

## Revisit when

The private bucket exists: store the files there, give `web-careerboost` read access to it, and lift the production
refusal. **Needed before the association's launch if it publishes documents** (human: Cloudflare account and keys).

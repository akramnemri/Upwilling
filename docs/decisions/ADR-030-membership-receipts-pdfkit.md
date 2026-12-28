# ADR-030 — Receipts: pdfkit, frozen in the database

- Status: Accepted (technical choices). Numbering, wording, retention and the production rule are provisional: PO to confirm
- Date: 2026-12-28
- Source: roadmap Task 5.5 (CB-02), `docs/ai/01_ARCHITECTURE.md` §11
- Checked the same day: the official documentation and npm pages of the three libraries, and a trial of pdfkit 0.21.0

## Context

Each paid membership gives a receipt, as a PDF, by email and in the account. The worker makes it: no browser in the
image, 320 MB of memory, both amd64 and arm64. Names and « € » must be right, and an issued receipt must never change.
The private bucket of ADR-008 does not exist.

## Decision

1. **pdfkit 0.21.0** (MIT, plain JavaScript, released November 2026). Loaded on first use, by the worker.
2. **Nunito Regular and Bold as TTF files** (OFL, from `@expo-google-fonts/nunito` 0.4.2), embedded in each PDF. pdfkit fails on
   the site's WOFF2 variable font. Ligatures are off: « fiscal » was read back as « fscal ».
3. **Three files next to the bundle**: the two fonts, and `data.trie`, which pdfkit's font library opens at start.
   `scripts/bundle-entries.mjs` copies them; CI draws a receipt inside the image on both architectures.
4. **Tagged PDF** with a title and a language, following pdfkit's PDF/UA instructions. Not checked with a validator yet.
5. **The PDF is stored in PostgreSQL** (about 15 KB, base64) with its text. It is backed up with the payment it proves, and later
   changes to the plan, the settings, the fonts or pdfkit cannot alter it.
6. **One receipt per order, not per membership**, with a `kind`: donations (Task 5.6) will use the same table. PostgreSQL
   itself refuses a second one.
7. **Numbers `CB-2026-0001`**, from 1 each year in Paris, one series for every kind. The next number is read and used under one lock, in the transaction
   that saves the receipt: a failure gives it back, so there is no gap and no double.
8. **In production, no payment is opened until the association's name, address and registration are filled in**: a
   placeholder would be frozen in the receipt. Elsewhere the placeholders stay visible.

## Alternatives

- **pdf-lib:** custom fonts need a second package; its last release seems to date from 2021; no tagged PDF documented.
- **@react-pdf/renderer:** built on pdfkit, with a dozen more packages, for a page this simple.
- **A headless browser:** hundreds of megabytes in the image, and too much memory for the worker.
- **A PostgreSQL sequence:** leaves a gap each time a transaction fails.
- **Drawing the PDF at each download:** the file would change with the library or the font.

## Consequences

- Tests read the text back with `pdfjs-dist` (Apache-2.0, development only). `@types/pdfkit` is still at 0.17: two casts.
- Nunito covers Latin letters, Vietnamese included. Other scripts would print as empty boxes.
- Receipts are never deleted: 10 years is the provisional retention, not automated.

## Revisit when

Invoices arrive (Task 7.4), volumes make the database copy heavy, or the PO or accountant changes the wording.

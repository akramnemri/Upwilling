# ADR-037 — Invoices: a register the database protects, and a tool that can be replaced

- Status: Accepted provisionally (neither the PO nor the accountant was available on 2026-12-29; either may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 7.4 (AC-09), ADR-011 and its update of 2026-12-28 (D3 to D5), `docs/phase0/essai-6.md`
- Checked the same day: Payload 3.94.2 and pdfkit 0.21.0, as installed

## Context

Each paid company order needs an invoice, and a credit note when the academy cancels the session. The real invoicing tool is not
chosen: it waits for the accountant. Numbers must have no gap or double, and an issued document must never change. Transfers and
purchase orders (Task 7.3) will need invoices issued before their payment.

## Decision

1. **A register, `invoices`, and a tool behind it.** The tool (`InvoicingTool`) gives a number and a PDF. The register keeps a
   copy of both with the content, and is all that orders, pages, emails and the admin know. Replacing the tool is one function,
   `invoicingToolFor`. Two changes to the interface of ADR-011: the PDF comes with the number, instead of a later call, and each
   call gets the caller's transaction, which our own tool needs for its numbers.
2. **The first tool is the site itself**: our numbers, drawn with pdfkit (ADR-030). « SPÉCIMEN — sans valeur » is written across
   every page, in the number and in the email, everywhere but in production. Production makes no invoice until « Réglages de
   vente » are validated, and then real ones. It sells nothing before that either (ADR-032).
3. **One continuous series per legal entity**, invoices and credit notes together, never restarted: `UW-000001`. Specimens have
   their own, `SPECIMEN-000001`, so that a test never takes a real number. The number is read and used under one lock, in the
   transaction that saves the document: a failure gives it back.
4. **One job per order, which looks at its state**: confirmed, it needs an invoice; to refund, a credit note for the invoice it
   has. The job can run twice, late or at the same moment as another. It is queued with the change of state, and a daily step
   queues again what is missing.
5. **The database makes it final.** A trigger refuses any change, deletion or emptying of the table, by anybody. Three things
   may still be noted: the email and the payment, once each, and the account, which can only be emptied. Constraints allow one
   invoice and one credit note per order, and a credit note only for the whole amount of the invoice of the same order.
6. **No invoice, no credit note.** An order paid without its seats, or cancelled in the seconds before its invoice was made, is
   refunded without either.
7. **Little about people.** The number of seats, not the participants' names. « Tarif réduit » instead of « Tarif membre »: the
   company's accounts need not learn that its buyer is a member of the association.
8. **The PDF is in PostgreSQL**, like the receipts, and served by one function that asks the access rule at every download.

## Alternatives

- **Pennylane or Stripe Invoicing now:** an account and a subscription that only the company can open.
- **A table for our tool and another for the register:** the same document twice, for a tool meant to be replaced.
- **Protection in code only:** one forgotten `overrideAccess` would be enough to alter an invoice.
- **A PostgreSQL sequence:** leaves a gap each time a transaction fails.
- **Two series, invoices and credit notes:** allowed, but one series is the simplest to check.

## Consequences

- An invoice made by mistake cannot be erased, on recette included. The owner of the table can lift the trigger: the tests do.
- An order that has an invoice cannot be deleted.
- If the VAT regime becomes « au taux normal » before an order's invoice is made, its job ends in error, for a human to settle.
- A real tool called inside our transaction holds the order's lock while it answers: it needs a short timeout.
- About 25 KB per document in the database and its backups.
- Validating « Réglages de vente » in production also accepts our own invoices. The accountant must have read a specimen first.

## Task 7.3

`Settlement` is `paid` or `due`. An invoice with a due date is already drawn and saved, and the trigger lets its payment be noted
once. Left to do: when to issue it, `markPaid`, bank details on the page, reminders.

## Revisit when

The accountant answers or chooses a tool; refunds are partial; the academy charges VAT; or issuing electronic invoices becomes
mandatory (September 2027), which our own PDF does not cover.

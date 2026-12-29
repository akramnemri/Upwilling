# Invoices and credit notes (Task 7.4, AC-09)

Each confirmed company order of the academy gets an invoice, and a credit note if the academy then cancels the session. An order by
transfer (Task 7.3) gets its invoice first, to be paid. Why it
works this way: [ADR-037](../decisions/ADR-037-invoices.md). Receipts of the association are something else
([membership.md](membership.md)).

## What happens

1. The payment's job confirms the order, or a transfer is ordered, and queues `companyInvoice`, in the same transaction.
2. That job issues the document the order's state calls for, and queues `companyInvoiceEmail`.
3. The buyer gets the PDF by email and finds it on their order's page. The academy's managers find it in « Ventes » → « Factures et
   avoirs »: « Aperçu » opens the PDF.

| Order                                        | Document    |
| -------------------------------------------- | ----------- |
| `confirmed`                                  | Invoice     |
| By transfer, waiting for its payment         | Invoice to pay, with the account. Once paid, its payment is noted in the register |
| By transfer, `cancelled`                     | Credit note that owes nothing, if the invoice was made |
| `to_refund`, with an invoice                 | Credit note |
| `to_refund`, without (paid without its seats) | None        |

The worker looks once a day for documents and emails still missing after an hour, and queues them again. It also makes the
invoices of the orders confirmed before this task.

**A credit note is not a refund.** A manager still refunds by hand in Stripe.

## Where the code is

| What                                                          | Where                                                           |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| What an order says on its invoice, when to issue               | `catalog/services/company-invoices.ts`                          |
| Emails                                                         | `catalog/tasks/company-invoice.ts`, `company-invoice-email.ts` |
| Register: issue once, email once, download                     | `commerce/services/invoices.ts`                                 |
| What a tool must do; the tool of today; which tool is used     | `commerce/services/invoicing-tool.ts`, `site-invoicing-tool.ts` |
| Mentions, amounts, drawing                                     | `commerce/invoices/`                                            |
| Fonts and page set-up, shared with the receipts                | `lib/pdf/`                                                      |

**To invoice something new:** in a job, lock the order (`lockOrder`), then call `issueInvoice` with its content in the same
transaction. It returns null if the order already has one. The lines must add up to the order's total.

**To plug in a real tool:** write its `InvoicingTool` and return it from `invoicingToolFor`. It must give back its first document
when asked twice with the same `reference`.

## Specimens

Everywhere but in production, each page says « SPÉCIMEN — sans valeur » and the number starts with `SPECIMEN`. In production,
nothing is issued until « Réglages de vente » are validated, and documents are then real. **Before ticking that box, have the
accountant read a specimen invoice and a specimen credit note.**

## Final documents

PostgreSQL refuses to change or delete a document, or to delete its order. An error is corrected by a credit note, never by an edit.
The protection is written by hand at the end of the migration `…_invoices`: keep it if that file is made again.

## Who reads them

|                          | Buyer | Manager of the academy | Super admin | Anybody else |
| ------------------------ | ----- | ---------------------- | ----------- | ------------ |
| Download the PDF         | own   | yes                    | yes         | 404          |
| List in the admin        | no    | yes                    | yes         | no           |
| Create, change or delete | no    | no                     | no          | no           |

## Personal data

| Data                                          | Purpose                      | Kept                                               |
| --------------------------------------------- | ---------------------------- | -------------------------------------------------- |
| Company, address, SIREN (one person may be the company) | Mandatory on an invoice | Accounting record, 10 years (to confirm). Not automated |
| Link to the buyer's account                   | Let them download it         | Until the account is deleted                       |

No participant, contact or email address is on the document. Jobs and logs hold numbers only. `exportInvoices` lists the documents of
an account; nothing is anonymised, since an accounting record is kept as it is.

## Questions, with today's answer

| Who        | Question                                                                       | Provisional answer                                   |
| ---------- | ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Accountant | Is the specimen complete and correct (question 8 of the brief)?                | Mentions listed by service-public, VAT exemption     |
| Accountant | One series for invoices and credit notes, `UW-000001`, never restarted?        | Yes                                                  |
| Accountant | May the site's own invoices be used in production until a tool is chosen?      | Yes, once « Réglages de vente » are validated         |
| Accountant | Paid without seats and refunded: is an invoice and its credit note needed?     | No, neither                                          |
| Accountant | Late-payment penalty: European Central Bank rate plus 10 points, 40 €?         | Yes                                                  |
| Accountant | Is the date of issue enough, or must the date of the training be apart?        | The session's dates are in the line                  |
| PO         | Names of the participants on the invoice (some funding bodies ask for them)?   | No, only the number of people                        |
| PO         | « Tarif réduit » on the invoice of a member's order?                           | Yes, without naming the association                  |
| PO         | Who refunds, and in how many days?                                             | A manager, by hand in Stripe; no delay is written     |

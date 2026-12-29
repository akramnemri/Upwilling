# Company orders (Tasks 7.1 and 7.3, AC-03 and AC-08)

A company orders seats in a public session of the academy and pays by card or by transfer. Code: `company-orders/`, `services/company-order*.ts`
and `components/company-order-*.tsx` in `apps/web/src/modules/catalog`. Why it works this way: ADR-032, and ADR-042 for the transfers. Individuals keep the
request form.

## Open it

« Paramètres du site » → « Fonctionnalités » → « Commandes d’entreprises », off by default. In production it also needs the
complete « Informations légales » and validated « Réglages de vente ». Off means: no link, no new order, no payment page
reopened. A buyer can still cancel, and a payment made is still recorded.

## States

| State             | Meaning                                                                | Next                                  |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------------- |
| `pending_payment` | Seats held, not paid                                                   | `confirmed`, `to_refund`, `cancelled` |
| `confirmed`       | Paid, seats confirmed                                                  | `to_refund` (session cancelled)       |
| `to_refund`       | Paid, but the seats were lost or the session cancelled: refund by hand | final                                 |
| `cancelled`       | Not paid in time, given up, or session cancelled                       | `to_refund` if money arrives anyway   |

Only money confirms (`applyOrderToCompanySeats`): the payment's job for a card, a manager for a transfer. The page the buyer comes back to changes nothing.

## Limits

20 seats per order; one unpaid order per buyer and session; 60 minutes to pay; orders close 2 hours before the start; 10
attempts an hour per IP address. The price comes from the database. The price the buyer saw is only compared with it: if it
changed, the order stops.

## Paying by transfer (Task 7.3, AC-08, ADR-042)

**Open it:** a super admin enters the holder, IBAN and BIC in « Réglages de vente », then a manager ticks « Paiement des commandes
d’entreprises par virement » in the site's settings. In production, no account means no transfer.

1. The buyer chooses « Virement bancaire » and may give their purchase order number. The seats are held.
2. The invoice to pay is made and emailed, with the account and the number to quote. The order's page shows the same.
3. Three days before the due day, a reminder. The day after it, another one, and an email to the academy's contact address.
4. **When the money is on the account**, a manager opens the order (« Catalogue » → « Commandes d’entreprises »), types the amount and
   the day of the bank statement, and clicks « Enregistrer le virement reçu ». The seats are confirmed and the buyer is told.
5. Otherwise the order ends the day after « Places gardées jusqu’au »: seats freed, credit note sent.

| Delay                                                   | Today                             | Where                            |
| ------------------------------------------------------- | --------------------------------- | -------------------------------- |
| To pay                                                  | 30 days                           | « Réglages de vente »            |
| Due before the session, at the latest                   | 5 days                            | `company-orders/transfer.ts`     |
| Seats kept after the due day                            | 7 days                            | same                             |
| Seats freed before the session, at the latest           | 2 days                            | same                             |
| Transfer refused if fewer days are left to pay          | 5                                 | same                             |
| Unpaid orders by transfer per buyer                     | 3                                 | same                             |

- Only the exact amount is accepted. For another amount, contact the company: nothing is recorded.
- Money that arrives after the end: record it all the same. The order becomes « À rembourser ».
- « Annuler la commande », on the same page, ends an order whose transfer will not come.
- Turning the switch off stops new orders by transfer only: those already waiting go on.
- Services: `company-transfers.ts` (record, cancel, remind), and `recordReceivedPayment` in `commerce`. The addresses of the two
  buttons are on the admin's host only (`collections/company-transfer-endpoints.ts`).

## Reductions (Task 7.2, AC-10, ADR-036)

One reduction per order: the best of the three. It is taken off the price of each person, and the order keeps a copy of it.

| Reduction | Set in the admin, « Catalogue »                                               | Applies when                                                                       |
| --------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Code      | « Codes promo »: percentage or amount per person, dates, limits, one training | The buyer types it, and it is valid when the order is placed                       |
| Member    | « Tarifs réduits »: one percentage                                            | The buyer ticks the box and has an active membership of Career Boost, same account |
| Group     | « Tarifs réduits »: percentages from a number of seats                        | The order has that many seats                                                      |

Both are empty at first: no reduction. Managers of the academy only. The calculation is in `company-orders/amounts.ts`, the rules of a
code in `company-orders/promo-codes.ts`, what is read from the database in `services/company-pricing.ts`.

- A use of a code is an order « En attente de paiement » or « Payée ». Cancelled, expired or to refund: given back.
- « Appliquer la réduction » only works out the price. If the total shown is not today's, nothing is ordered and the new total appears.
- 30 submissions with a code an hour per IP address, against guessing.
- Lock order: the session, then the code (`lockPromoCode`). Lock nothing after a code.

## Online courses

`applyOrderToCompanySeats([...])` in `payload.config.ts` takes handlers. Each is called once when the seats are confirmed, inside
the payment's transaction: pass its `req` everywhere. If it fails, the payment's job is tried again. Today: the `lms` module
invites the participants to the training's online courses, and takes that back when the order becomes `to_refund` ([lms.md](lms.md)).

## Invoices

A confirmed order gets an invoice, and a credit note if it becomes `to_refund` afterwards: [invoices.md](invoices.md). `moveCompanyOrder`
queues the job.

## Statistics

`moveCompanyOrder` and `startCompanyOrder` count each step, without saying whose ([purchase-funnel.md](purchase-funnel.md)).

## Who reads the orders

The buyer (their own), the managers of the academy (not its editors) and super admins. Nobody writes them.

## Personal data

| Data                                          | Purpose              | Kept                                                  |
| --------------------------------------------- | -------------------- | ----------------------------------------------------- |
| Company, SIREN, billing address, contact      | Order, invoice | Paid: accounting record. Unpaid: erased 30 days after the end |
| Names and email addresses of the participants | Know who comes       | Same                                                  |
| Purchase order number of the company          | On the invoice       | Same                                                  |
| « Tarif membre » (the buyer is a member)      | Justify the price    | Same                                                  |

The worker erases the unpaid ones daily (`eraseUnpaidCompanyOrders`). The invoice and the credit note of an unpaid transfer are accounting records: they stay. Participants receive no email about the session; only, when the training has an online course and the academy opened them, a link to it. Jobs and logs hold
the order's number only. `exportCompanyOrders` gives the orders a person made or takes part in: show them their own line only.
`anonymizeCompanyOrders` empties the unpaid ones and says how many were kept.

## Questions about the transfers, with today's answer

| Who        | Question                                                                          | Provisional answer                                        |
| ---------- | --------------------------------------------------------------------------------- | --------------------------------------------------------- |
| PO         | May people come before the company has paid (public bodies, large companies)?       | No: seats are confirmed by the money only                 |
| PO         | How long are seats kept?                                                          | 7 days after the due day, freed 2 days before the session |
| PO         | How many unpaid orders by transfer may one buyer have?                            | 3                                                         |
| PO         | Who records the transfers, and who reads the site's contact address?              | Any manager of the academy                                |
| PO         | Another amount arrives: what then?                                                | Nothing is recorded; a person contacts the company        |
| PO         | Are the texts of the form, the page and the emails right?                         | Provisional                                               |
| Accountant | Payment terms: 30 days from the order, and at the latest 5 days before the session? | Yes                                                       |
| Accountant | Is an invoice issued before the training and its payment right, or a pro forma first? | An invoice, at once                                      |
| Accountant | A credit note for an order nobody paid: right? With that reason?                  | Yes: « commande annulée avant son paiement »              |
| Accountant | Does the company need a second copy of its invoice once paid?                     | No: the payment is noted in the register only             |
| Accountant | Money that comes after the credit note: which document?                           | None is made; refunded by hand                            |
| Accountant | Which account receives the transfers?                                             | None entered                                              |

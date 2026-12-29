# Company orders (Task 7.1, AC-03)

A company orders seats in a public session of the academy and pays by card. Code: `company-orders/`, `services/company-order*.ts`
and `components/company-order-*.tsx` in `apps/web/src/modules/catalog`. Why it works this way: ADR-032. Individuals keep the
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

The payment's job is the only thing that confirms (`applyOrderToCompanySeats`). The page the buyer comes back to changes nothing.

## Limits

20 seats per order; one unpaid order per buyer and session; 60 minutes to pay; orders close 2 hours before the start; 10
attempts an hour per IP address. The price comes from the database. The price the buyer saw is only compared with it: if it
changed, the order stops.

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
| Company, SIREN, billing address, contact      | Order, invoice | Paid: accounting record. Unpaid: erased after 30 days |
| Names and email addresses of the participants | Know who comes       | Same                                                  |
| « Tarif membre » (the buyer is a member)      | Justify the price    | Same                                                  |

The worker erases the unpaid ones daily (`eraseUnpaidCompanyOrders`). Participants receive no email about the session; only, when the training has an online course and the academy opened them, a link to it. Jobs and logs hold
the order's number only. `exportCompanyOrders` gives the orders a person made or takes part in: show them their own line only.
`anonymizeCompanyOrders` empties the unpaid ones and says how many were kept.

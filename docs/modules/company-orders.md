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

## Online courses

`applyOrderToCompanySeats([...])` in `payload.config.ts` takes handlers. Each is called once when the seats are confirmed, inside
the payment's transaction: pass its `req` everywhere. If it fails, the payment's job is tried again. Today: the `lms` module
invites the participants to the training's online courses, and takes that back when the order becomes `to_refund` ([lms.md](lms.md)).

## Who reads the orders

The buyer (their own), the managers of the academy (not its editors) and super admins. Nobody writes them.

## Personal data

| Data                                          | Purpose              | Kept                                                  |
| --------------------------------------------- | -------------------- | ----------------------------------------------------- |
| Company, SIREN, billing address, contact      | Order, invoice (7.4) | Paid: accounting record. Unpaid: erased after 30 days |
| Names and email addresses of the participants | Know who comes       | Same                                                  |

The worker erases the unpaid ones daily (`eraseUnpaidCompanyOrders`). Participants receive no email about the session; only, when the training has an online course and the academy opened them, a link to it. Jobs and logs hold
the order's number only. `exportCompanyOrders` gives the orders a person made or takes part in: show them their own line only.
`anonymizeCompanyOrders` empties the unpaid ones and says how many were kept.

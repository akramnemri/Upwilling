# ADR-042 — Bank transfers: an invoice to pay, seats kept for a while, money recorded by hand

- Status: Accepted provisionally (neither the PO nor the accountant was available on 2026-12-29; either may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 7.3 (AC-08), ADR-011, ADR-032, ADR-037, `docs/phase0/essai-6.md`
- Checked the same day: Payload 3.94.2, as installed

## Context

Many companies cannot pay by card: they need an invoice first, with their purchase order number on it, and pay by transfer weeks
later. Meanwhile their seats cannot be sold to anybody else, and nothing tells the site that the money has arrived.

## Decision

1. **The means of payment is chosen with the order, for good.** An order by transfer never opens a page at Stripe, so nobody can pay
   it twice. To change, cancel and order again.
2. **The invoice comes first.** The job of ADR-037 issues it with its due day, the purchase order number and the academy's account.
   The buyer quotes the invoice's number in the transfer. The order's page shows the account from the invoice itself, so
   that both always agree.
3. **Deadlines are calendar days in France**, worked out once and saved on the order:

   | Day                 | Rule                                                                                      |
   | ------------------- | ----------------------------------------------------------------------------------------- |
   | Due                 | Payment terms of « Réglages de vente » (30 days), at the latest 5 days before the session |
   | Seats kept until    | 7 days after the due day, at the latest 2 days before the session                         |
   | Transfer not offered | Fewer than 5 days would be left to pay (or the payment terms, if shorter)                |

   The seats use the deadline every held seat has, set to early afternoon on the day after, so that a manager can look at the account that
   morning. No seat waits for a payment once its session has started, even if the session was brought forward.
4. **Seats are held in full, as for a card**: same lock on the session, same count. They cannot be oversold. To limit what a
   transfer can block, a buyer may have three such orders waiting at most.
5. **A manager of the academy records the money**, from the order in the admin: amount and day, typed from the bank statement. Only
   the exact amount is accepted. Commerce's order is locked first, as by Stripe's webhook, and the same handlers run:
   seats confirmed, online courses opened, invoice noted as paid. A second click finds a paid order. The order keeps who recorded it.
6. **Money is never ignored.** Recorded after the seats were freed, it makes the order « À rembourser », as with a card.
7. **Two reminders, once each**, 3 days before the due day and the day after it. The second also tells the academy, at the site's
   contact address, to look at its account.
8. **An unpaid order ends by itself**: seats freed, and a credit note for its invoice, which says that nothing is owed either way.
   The buyer or a manager can end it sooner.
9. **The account is a setting** that only super admins change (« Réglages de vente »), checked when saved. It is in no file
   of the repository. Outside production, a placeholder shows what is missing. In production, transfers are refused without it.
10. **Its own switch, off by default**, and useless without the one of the company orders.

## Alternatives

- **Transfers through Stripe, matched automatically:** 0.5 % per payment, and an account only the company can open.
- **Reading the bank's statements:** a paid service with access to the company's account.
- **Seats confirmed on a purchase order, before any payment:** the academy would bear the unpaid ones. For the PO.
- **Not holding seats until the money arrives:** a company could pay for seats that no longer exist.
- **Accepting a partial amount:** needs partial invoices and refunds.

## Consequences

- Seats may be blocked for five weeks by an order that is never paid.
- Whoever changes the account in the settings changes where companies send their money: super admins only, and the invoices
  already issued keep the old one.
- An order recorded as paid by mistake cannot be undone in the site.
- A credit note issued for an unpaid order still says that nothing is owed if the money arrives later. The order's page and an email say
  that it is to be refunded.
- The purchase order number is on the invoice, so it is kept as long as the invoice is.

## Revisit when

The PO or the accountant answers; companies ask to come before they pay; or there are too many transfers to record by hand.

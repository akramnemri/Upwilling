# ADR-034 — Pricing rules: one reduction, off the price of a person, uses counted from the orders

- Status: Accepted provisionally (the PO was not available on 2026-12-29 and may change any of it)
- Date: 2026-12-29
- Source: roadmap Task 7.2 (AC-10), ADR-032

## Context

The academy wants promo codes with limits, a price for the members of Career Boost and group prices, on company orders. What the
page shows, what the order keeps and what Stripe charges must be the same to the cent; a limit must hold when several buyers
order at once; and the academy and the association are two data controllers.

## Decision

1. **The best reduction applies, alone.** Never two together. At the same amount, a code is not used.
2. **A reduction is taken off the price of one person**, in whole cents; half a cent goes to the customer. The total is that price
   times the seats: one line at Stripe, no remainder to spread. A fixed amount is therefore « par personne ».
3. **One calculation**, `company-orders/amounts.ts`. The form runs it to show the total while people are added; the server runs
   it again, in the order's transaction, and refuses the order if the price shown differs.
4. **Uses are counted, not stored.** A code's uses are the orders waiting for payment or paid. There is no counter to repair: an
   order cancelled, expired or to refund gives its use back by changing state. The code's row is locked while an order is placed,
   after the session's; nothing is locked after it.
5. **The order keeps a copy** of the reduction (kind, wording, amount, code). Changing a code never changes an order. A used code
   cannot be deleted, only stopped.
6. **The member rate is asked for.** The buyer ticks a box; only then does the academy ask `membership` whether this account is
   a member, and gets a yes or a no. It applies to the whole order. An unpaid order forgets it after 30 days, with the rest.
7. **Same rates for every training**, in one document (« Tarifs réduits »), empty by default. A code may be kept for one training.
8. **90 % at most, and at least 0,50 € left per person** (Stripe charges nothing below). A free order does not exist online.
9. **Prices belong to the academy's managers**: its editors and the association's staff see neither codes nor rates.

## Alternatives

- **Stripe coupons:** a second place that decides a price and counts uses, and it cannot see members or seats.
- **A counter on the code:** faster to read, but every way an order can end would have to give its use back, exactly once.
- **Adding reductions together:** easy to sell at a loss by accident, and hard to explain on an invoice.
- **A member price on each training:** finer, but one more field to fill in and keep right on every training.

## Consequences

- A code can be blocked for up to an hour by somebody who does not pay (24 hours if Stripe's `expired` event is lost).
- A member may order up to 20 seats at the member rate for people who are not members.
- The academy's managers see « Tarif membre » on an order, so that its buyer is a member. The form says so; its wording is to be
  validated.

## Revisit when

The PO sets the real rates; individuals may pay online; invoices (7.4) must show reductions.

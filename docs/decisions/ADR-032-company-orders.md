# ADR-032 — Company orders: seats held first, card only, all or nothing

- Status: Accepted provisionally (the PO was not available on 2026-12-28 and may change any of it)
- Date: 2026-12-28
- Source: roadmap Task 7.1 (AC-03), ADR-011 and its update of 2026-12-28

## Context

A company must be able to order seats in a public session and pay online. Individuals may not yet: the rules of the training
contract need a lawyer. Seats are scarce, a payment page lives for minutes or hours, and Stripe's answer may come late, twice
or in the wrong order. Nothing may be sold twice, and no money may be received without a trace of what it is for.

## Decision

1. **A `company-orders` collection in `modules/catalog`**, linked to commerce's order by its reference. Commerce knows about
   money only; the catalogue knows who comes to which session. Each seat is a row of `seat-reservations` with a `companyOrder`
   and no participant account, so one count and one lock cover people and companies.
2. **Seats are held before the payment page opens**, in one transaction with the session locked: seats, order and company order
   are saved together. Stripe is called afterwards.
3. **Lock order: commerce's order, then the session.** An order is never locked while a session is held.
4. **Cards only, and 60 minutes to pay.** A delayed method (SEPA debit) answers after days, longer than seats can be kept.
   The seats themselves are held 24 hours, as for people, so a late webhook still finds them; the page's `expired` event
   normally frees them after an hour.
5. **All the seats or none.** Paid without its seats, an order becomes « À rembourser » and the buyer is told. A manager refunds
   by hand in Stripe.
6. **A verified account for the buyer**, as the architecture asks (§8). One unpaid order per buyer and session, enforced by the
   database: a double click finds the first order.
7. **Off by default, and refused in production** while the academy's legal details are incomplete or the sales settings are not
   validated. A payment already made is always recorded.
8. **VAT in one file** (`company-orders/amounts.ts`). Today: the price excluding tax with the wording of the sales settings,
   marked provisional until they are validated. With the regime `standard`, nothing is sold online.

## Alternatives

- **Hold the seats when the payment arrives:** no seat is blocked for nothing, but two companies can pay for the same one.
- **Seats inside commerce's order:** commerce would depend on the catalogue, and memberships use it too.
- **Confirm the seats still free when some were lost:** the company did not agree to send fewer people.

## Consequences

- Somebody may block up to 20 seats for an hour without paying. Limited by the account, one unpaid order per session and 10
  orders an hour per IP address.
- If the `expired` event never comes, the seats and the order wait up to 24 hours, unless the buyer cancels.
- After an outage of ours longer than 24 hours, a payment becomes « À rembourser » even if seats are free.
- A participant who also holds a seat of their own is counted twice: nothing compares the two.
- Refunds are not tracked on the site.

## Revisit when

The PO or the accountant settles VAT; transfers and purchase orders (7.3) or invoices (7.4) are built; individuals may pay.

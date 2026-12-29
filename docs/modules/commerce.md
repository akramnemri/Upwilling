# Module `commerce` — payment core and Stripe simulator (base of Task 5.5)

Orders paid online through Stripe Checkout, for both sites, or by transfer for the companies (`recordReceivedPayment`,
`docs/modules/company-orders.md`). Code: `apps/web/src/modules/commerce`. Decisions: ADR-011
and its update of 2026-12-28 (everything is simulated until the real accounts and the legal answers exist). Used by the
membership (`docs/modules/membership.md`, Task 5.5) and donations (`docs/modules/donations.md`, Task 5.6) and company orders
(`docs/modules/company-orders.md`, Task 7.1). Invoices and credit notes: `docs/modules/invoices.md` (Task 7.4).

## From the order to the payment

1. `placeOrder` creates the order (« En attente de paiement »). The server computes the total, in cents. The caller
   gives a reference per form submission: sent twice, it gives the same order.
2. `openPaymentPage` asks Stripe for the hosted payment page of that order, one per order, valid 24 hours, or
   less with `lifeMinutes` (donations: 35 minutes, counted from the order). `cardOnly` refuses the delayed methods.
3. The customer pays on Stripe's page. The page they come back to proves nothing and changes nothing.
4. Stripe calls `/api/webhooks/stripe/<site>` on the **hooks host** (the admin host refuses it). The signature is
   checked with that site's secret; the event and its job are stored in one transaction; the answer is 200.
5. The worker applies the event to the order, holding the order's lock. Payment events have their own queue
   (`jobs/queue.ts`), which the worker runs before emails and page refreshes (ADR-007, update of 2026-12-28).

| Event                                                       | Order                   |
| ----------------------------------------------------------- | ----------------------- |
| `checkout.session.completed`, paid                          | Payée                   |
| `checkout.session.completed`, not paid yet (delayed method) | Paiement en cours       |
| `checkout.session.async_payment_succeeded` / `_failed`      | Payée / Paiement refusé |
| `checkout.session.expired`                                  | Abandonnée              |

Events may arrive twice or in the wrong order: a unique event id, the lock and `nextStatus` (`order-status.ts`) make
that harmless. A paid order never changes state. If the amount or the currency differs from the order, nothing is
applied and the job stays in error in « Tâches de fond ».

**Rule: no order is updated without its lock.** Payload writes back every field of a document, not only the ones that
change, so an update made from an older copy can undo a payment. Use `lockOrder` then `updateLockedOrder`, inside
`inTransaction`, and decide from the order that `lockOrder` returned.

**To sell something new:** call `placeOrder` and `openPaymentPage` from a server action (rate limit, kill switch), and
add a handler to `processStripeEventTask([...])` in `payload.config.ts`. It is told of every change of an order's status,
in the same transaction, order locked: pass its `req` everywhere so that both are saved together. `placeOrder` also
takes a `req`, to save the order with what it pays for. `closePaymentPage` closes a page nobody needs any more; `findOpenPaymentPage` gives the address of one still open. Buyers without an account need an anti-bot check and tighter limits:
see donations.

## Simulated payments on your computer

Needs PostgreSQL. In `apps/web/.env.local`, uncomment the five `STRIPE_*` lines copied from `.env.example`. Then, from
`apps/web`, each in its own terminal:

1. `pnpm dev`
2. `pnpm stripe:simulator`
3. `pnpm worker`
4. `pnpm payment:test` (or `pnpm payment:test careerboost`): prints an address to open in the browser.

Choose what Stripe answers: pay, pay with the event sent twice, card refused, delayed payment accepted or refused (the
result comes 5 seconds later; not offered on a card-only page), abandon. See the result in the admin, « Ventes » → « Commandes ». With `pnpm dev` on
another port, set `APP_PORT` for the simulator.

The simulator keeps nothing: restarted, it forgets its pages. It proves our side only; `docs/integrations/stripe.md`
lists what remains to check with the real Stripe.

## Legal settings

« Ventes » → « Réglages de vente », one document per site: VAT regime and wording, payment terms, withdrawal delay,
first payment cap, online payment by individuals, the account for the transfers, and « Réglages validés par le comptable et le juriste ». Without a
document, provisional defaults apply (`services/legal-settings.ts`). Company orders and invoices use the VAT regime, its
wording, the payment terms, the account and the validation; the other values wait for the tasks that need them.

**In production:** no simulator, no Stripe test key (the container does not start), no test event (refused), and no
order for a site whose settings are not validated.

## Who can do what

|                                           | Visitor, public account, trainer, editor | Manager of the site | Super admin |
| ----------------------------------------- | ---------------------------------------- | ------------------- | ----------- |
| Read orders and Stripe events             | no                                       | own site            | every site  |
| Create, edit, delete an order or an event | no                                       | no                  | no          |
| Read the legal settings                   | no                                       | own site            | every site  |
| Change the legal settings                 | no                                       | no                  | yes         |

## Personal data

| Data                         | Purpose                                                          | Kept                                                                                                                                                                    |
| ---------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer name, email (order) | Payment page, receipt, accounting                                | Paid order: accounting record, 10 years. Never paid: donations and company orders 30 days; memberships 12 months, **step ready, off until the PO confirms** ([retention.md](../analytics/retention.md)) |
| Stripe event                 | Proof of what was received: ids, type, amount. No name, no email | Same as its order                                                                                                                                                       |

`exportOrders` gives a person's orders on one site. `anonymizeOrders` empties the name and email of those never paid and
says how many were kept. `eraseUnpaidCustomers` does it for one kind of order past its delay; the worker uses it for donations and company orders.

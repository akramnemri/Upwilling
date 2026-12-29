# Purchase funnel (Task 7.5, DA-02)

Where companies stop when they order seats in a session. Why it works this way: [ADR-040](../decisions/ADR-040-purchase-funnel.md).
Events and their switch: [analytics.md](analytics.md). Orders: [company-orders.md](company-orders.md).

## See it

« Parcours d’achat » in the admin menu (`/admin/parcours-achat`), read-only: super admins and the academy's managers, 404 for
everyone else. One month (this one and the twelve before), all trainings or one. Nothing is counted while the academy's
« Mesure d’audience » switch is off.

## What is counted

| Event | Counted | Once because |
|---|---|---|
| `order_form_opened` | The form is really shown (open, with a price and seats). Not to robots | One per buyer, session and day (`RATE_LIMITS.orderFormOpened`) |
| `order_placed` | The order and its seats are saved | Same transaction |
| `order_payment_opened` | The order's page at Stripe is saved | First time only, with the order locked |
| `order_paid` | Paid, seats confirmed | Change of state |
| `order_cancelled` | `reason`: `given_up` (the buyer), `expired` (not paid in time), `session_cancelled` (the academy) | Change of state |
| `order_to_refund` | `reason`: `seats_lost` (paid too late), `paid_after_cancellation`, `session_cancelled` | Change of state |

Properties: `training` and `session` (ids of the catalogue), `seats`, `payment` (`card` or `transfer`; none means `card`), then `reduced` (yes or no) before the payment, or `reduction`
(`none`, `code`, `member`, `group`) after it. Never a buyer, a company, an order, a code, an amount or a time.

**The day of an order's events is the day it was placed**, also for a refund weeks later.

## How the screen counts

- **Lost** = the step before minus this one, never below zero.
- **Not paid** = placed minus paid. Each reason comes from an event; what is left is still waiting, or its end was not counted.
- **Transfers** (Task 7.3) have no payment page: they are left out of that step and its loss, and one line says how many there are. At
  the last step they are lost only once their order has ended. A manager who ends one counts as « Pas payée à temps ».
- An order paid too late is « à rembourser », not « payée ».
- **Page views** come from the page counters, rounded, and are not a step. Renaming a training's address starts them again.

## Code

In `apps/web/src/modules/catalog`: `services/purchase-events.ts` (called by `moveCompanyOrder` and `startCompanyOrder`),
`services/order-form-opened.ts` (called by the form's page, after its answer), `funnel/report.ts` (the arithmetic),
`services/purchase-funnel.ts` (access and reading), `components/PurchaseFunnel.tsx`. The form's page must not get a `loading.tsx`
without thinking about it: links would then prepare the page in advance, and could count an opening nobody made.

A new way for an order to end must give its reason to `moveCompanyOrder`: without one it counts as `expired`.

## Personal data

None in the events. The rate limits' table holds a keyed hash of the buyer and the session until the day (UTC) ends; the worker then
deletes it. Events go after 13 months.

## Undoing the migration

`down` deletes the order events for good, since the older list of names cannot hold them; the other events stay as they are. The
orders themselves are not touched. Running `up` again starts the counts from zero.

## Test by hand

1. As a super admin, turn on « Mesure d’audience » and « Commandes d’entreprises » for the academy. Start the worker and the
   Stripe simulator.
2. As a buyer, open the order form of a session, reload it twice, then order 2 seats and pay.
3. Order again with another account and cancel; order a third time and choose « Abandonner » at the simulator.
4. In the admin, open « Parcours d’achat »: 3 forms if three accounts were used, 3 orders placed, 3 payment pages, 1 paid; one
   « Annulée par l’acheteur », one « Pas payée à temps ».
5. Choose the training, then another one: the second shows nothing.
6. Log in as a manager of Career Boost: no menu entry, and the address answers 404.

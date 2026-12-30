# Stripe — verified requirements

Checked 2026-12-28 against Stripe's docs (sources: `docs/phase0/essai-6.md`). Two separate accounts, one per legal entity
(ADR-011). **First run against the real Stripe: 2026-12-30**, on recette, in a sandbox, with one test account for both sites: a company
order, a membership and a donation, paid with Stripe's test card. The same day, donations with a refused card then a good one, and with 3-D Secure: one payment and one receipt each. Not tried yet: a delayed method, a refund. The simulator
is described in `docs/modules/commerce.md`.

| Topic             | Verified                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Package           | `stripe` 23.4.0, which sets the API version (`2026-12-16.endive`)                                                           |
| Payment page      | Checkout, hosted. No card data on our servers                                                                               |
| Webhook signature | `Stripe-Signature` on the raw body, 300 seconds of tolerance                                                                |
| Webhook delivery  | Retried for up to three days; may arrive twice or in the wrong order                                                        |
| Closing a page    | `sessions.expire`, open pages only; any other is refused (2026-12-28)                                                       |
| Life of a page    | `expires_at`, 30 minutes to 24 hours after its creation (2026-12-28)                                                        |
| Cards only        | `allowed_payment_method_types: ["card"]`; `payment_method_types` is no longer a parameter of `sessions.create` (2026-12-28) |
| Address of a page | `sessions.retrieve` gives `url` while the page is open, `null` afterwards (2026-12-28)                                      |
| Repeated calls    | `Idempotency-Key`, kept at least 24 hours                                                                                   |
| Our limits        | 5 s timeout, 2 retries, every write with an idempotency key                                                                 |

## Variables

| Variable                                                                 | Container              | Value                                          |
| ------------------------------------------------------------------------ | ---------------------- | ---------------------------------------------- |
| `STRIPE_SECRET_KEY__UPWILLING`, `STRIPE_SECRET_KEY__CAREERBOOST`         | that site's `web` only | `sk_test_…`; `sk_live_…` in production only    |
| `STRIPE_WEBHOOK_SECRET__UPWILLING`, `STRIPE_WEBHOOK_SECRET__CAREERBOOST` | `cms`                  | `whsec_…` of that account's endpoint           |
| `STRIPE_API_URL`                                                         | local only             | the simulator's address; refused in production |

A missing variable closes payments for that site (503) and nothing else.

## Plugging in a real account (human)

1. Create the account, in the legal entity's name. Test mode works before activation.
2. Set the test keys, remove `STRIPE_API_URL`.
3. Locally: `stripe listen --forward-to http://hooks.localhost:3000/api/webhooks/stripe/<site>` with the Stripe CLI, and
   its `whsec_…` as the webhook secret.
4. On a server: one webhook endpoint per account, `https://<hooks host>/api/webhooks/stripe/<site>`, with the four
   `checkout.session` events: `completed`, `async_payment_succeeded`, `async_payment_failed`, `expired`.
5. Check with Stripe's test cards what the simulator cannot: accepted, refused, 3-D Secure, a delayed method, the page in
   French, an event sent again from the Dashboard.
6. Production: live keys, legal settings validated, then one small real payment, refunded.
7. Closing a page: Stripe's docs do not say which error a paid page gives, nor clearly that closing one by hand sends
   `expired`. The code reads the page's status after any error, and the membership does not wait for the event; check
   that the order ends « Abandonnée ».
8. Donations: check Radar's settings and alerts against card testing, and that a page closes 35 minutes after the order.

## Recette on the laptop (human)

Recette has no public hooks host, so Stripe cannot call it. `infra/server/scripts/recette-stripe.ps1` asks for the test key (hidden), writes the
four variables in recette's `.env`, starts `cms` and the two sites again, then runs one `stripe listen` per site on recette's own network: the
containers `upwilling-recette-stripe-upwilling` and `-careerboost`. They fetch the events, so nothing new is open to the internet. The same test account
may serve both sites here: each event names its site and the other one ignores it. Production keeps two accounts (ADR-011).

- **Change the key:** run the script again.
- **Paid, but still waiting on recette:** a listener that loses its connection (laptop asleep, network cut, once for no known reason) misses the events of that time, and
  Stripe does not send them again to a listener. Seen on 2026-12-30: 20 minutes, two payments. Send them again:
  `docker exec upwilling-recette-stripe-careerboost stripe events list --limit 10`, then
  `docker exec upwilling-recette-stripe-careerboost stripe events resend <evt_…>`. An event received twice changes nothing. Production has a real
  webhook endpoint, which Stripe retries for three days.
- **Undo:** `docker rm -f` the two listeners, empty the four variables in `.env`, start recette again.
- The previous settings stay in `.env.before-stripe`, which holds secrets too: delete it once recette works.

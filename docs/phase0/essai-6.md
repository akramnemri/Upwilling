# Essai 6 — Payments and invoicing

- Phase 0, Essai 6. Roadmap milestone M4, Task 4.2. Written 2026-12-28, on `develop` = `d3475c7`.
- **Result: conclusive for our side of the payment path; not yet proven against Stripe itself** (no Stripe account
  exists). A payment event gives one paid order and one place per participant, whatever Stripe repeats, reorders or
  sends at the same moment. Invoice numbers have no gap or duplicate under concurrent issue.
- **Recommendation (provisional, for the decision session, Task 4.3):**
  1. Keep ADR-011 (Stripe Checkout, two accounts, webhook → stored event → job).
  2. For invoices, use a **dedicated invoicing tool with an API**, provisionally **Pennylane Essentiel (24 € HT a
     month)**, rather than Stripe Invoicing plus an approved platform. The accountant's own tool wins if they have one.
  3. **Ask the accountant about the training VAT exemption first.** If it applies, training sales appear to be outside
     the e-invoicing reform, and the choice of tool becomes a matter of convenience, not of compliance.
- **Finding that changes the product:** a person who buys training for themselves may not be asked for any money
  during the withdrawal period, nor for more than 30 % when it ends. « Pay in full by card now » therefore cannot be
  offered to them as it stands (see below).
- Nothing here is tax or legal advice. Every VAT or legal point is **to confirm with the accountant** (or a lawyer).
- The code stays on `spike/essai-6-payments` and is never merged. VLAB is out of scope (ADR-015).

## What was built

A `commerce` module in the existing application, using the existing jobs queue. `stripe` 23.4.0 (API version
`2026-12-16.endive`), Payload 3.94.2, PostgreSQL. Money is integer cents throughout.

| Path | How it works |
|---|---|
| Online payment | The server creates the order and its price, then a Stripe Checkout page with one idempotency key per order. |
| Webhook | Signature checked on the raw body; the event is stored under its unique Stripe id and its job queued in the same transaction; answer 200. |
| Job | Locks the order, checks amount and currency, applies the new state, creates one enrollment per participant (a stand-in for the LMS). |
| Bank transfer | Invoice first; a site manager records the transfer; only the exact amount is accepted; places are then given. |
| Purchase order | Needs the PO number, the company's SIREN and terms of at most 60 days; a manager accepts it; places are given at once, payment comes at the due date. |
| Several participants | One order, one session, 1 to 50 people; total = price × people; the same person twice is refused. |
| Invoice number | A counter row per legal entity, locked until the invoice is saved. A failed invoice releases its number. |

Only the facts needed are kept from a Stripe event (ids, state, amount): its full content holds the customer's name,
email and address.

## Proof

31 integration tests on a real PostgreSQL, plus unit tests of the state rules and the invoice content, all passed
locally. CI on the spike's draft PR: every job green on `7b8f8aa` (akramnemri/Upwilling#61, run
52191099938): build, tests, end-to-end, visual and Docker. The PR is closed and the branch kept.

| Question | Answer | Evidence (`tests/integration/commerce.test.ts`) |
|---|---|---|
| Same event delivered twice, or ten times at once? | One stored event, one job. | « applies an event delivered again only once », « survives ten deliveries » |
| Same event processed five times at once, or two events of one order together? | One enrollment per participant. | « enrolls once when… » (2 tests) |
| Bad signature, changed body, old signature, other site's secret? | 400, nothing stored. | « refused webhooks » |
| Events out of order? | Money received always wins; a late « expired » or « failed » never cancels a paid order. | « events out of order », 11 cases in `order-status.test.ts` |
| Failed or abandoned payment? | Order « refusé » or « annulée », nobody enrolled. | same |
| Amount different from the order? | Not marked paid; the job fails visibly in « Tâches de fond ». | « does not mark an order paid when the amount differs » |
| One site reaching the other's money? | No: not by webhook, admin API or staff action. No one edits these records by API, not even a super admin. | « tenant isolation » |
| Invoice numbers under concurrent issue? | 24 invoices on two entities, each asked for twice at once: two unbroken sequences. | « invoice numbers » |

The concurrency test was checked by removing the lock: it then fails. The webhook route was also called over real
HTTP on a local Next.js server (signed, repeated, unsigned, bad signature, unknown site, public host): all as expected.

## What remains unproven against real Stripe

The events were written and signed by us, with Stripe's own library; Checkout calls went to a small local server.
`stripe-mock` was not used: it is stateless, returns fixed answers and does not send webhooks, so it would have proved
little more. Therefore **not proven**: that real events have the shape we expect; that Checkout accepts our parameters
and shows the page in French; which payment methods appear; 3-D Secure; delayed methods end to end; Stripe's real
retries; refunds and disputes (not built).

Steps for a human, later (about half a day, with a developer for steps 4 to 7):

1. Create the academy's Stripe account, then the association's, each in its own legal entity's name. Test mode works
   before the accounts are activated for real payments.
2. In each account, copy the **test** secret key into the environment: `STRIPE_SECRET_KEY__UPWILLING`,
   `STRIPE_SECRET_KEY__CAREERBOOST`. Never in the chat, the repository or the database.
3. Choose the payment methods in the Dashboard (cards; SEPA debit is optional).
4. Install the Stripe CLI, `stripe login`, then `stripe listen --forward-to
   http://admin.localhost:3000/api/webhooks/stripe/upwilling`; put the `whsec_…` it prints in
   `STRIPE_WEBHOOK_SECRET__UPWILLING`.
5. Pay a test order with Stripe's test cards: accepted, refused, 3-D Secure; abandon one; resend an event.
6. Repeat with a delayed method (SEPA debit test account), success and failure.
7. On recette, add one webhook endpoint per account, at `https://<hooks host>/api/webhooks/stripe/<site>`, with the
   four `checkout.session.*` events: `completed`, `async_payment_succeeded`, `async_payment_failed`, `expired`. This
   needs a public address without recette's password for that path.

## Sample invoice

[`essai-6/facture-exemple.pdf`](essai-6/facture-exemple.pdf): invented companies and numbers, a purchase order for
three participants. It carries the mentions listed by service-public [1]: dates, unique number, both parties with
SIREN and VAT numbers, PO number, lines, VAT or the reason there is none, due date, early-payment discount, late
penalties, the 40 € indemnity; plus, from the reform, the customer's SIREN and the nature of the operation; plus the
training declaration number with its fixed wording [2]. The delivery address and « TVA sur les débits » do not apply
to this example. **The VAT wording is to confirm**: VAT rules are moving from the CGI to the CIBS [3], and we found no
official page giving the new article for private training bodies.

**Library: `pdfkit` 0.21.0** (MIT, last published November 2026). It draws directly, needs no browser, and
`@react-pdf/renderer` and `pdfmake` are themselves built on it. `pdf-lib` was ruled out: no release since 2022. The
sample is a plain PDF, **not** a Factur-X file; with the recommended option the tool produces the legal document.

## The French e-invoicing reform

Checked 2026-12-28. Confidence is stated because impots.gouv.fr was in maintenance all day and economie.gouv.fr and
Legifrance refused automated reading.

| Point | What the source says | Source |
|---|---|---|
| Receiving | Every VAT-registered business in France, since **1 September 2026**, through an approved platform. Businesses under the small-business VAT scheme (« franchise en base ») are included. | [1], [4] |
| Issuing | Small and medium companies and micro-companies: **1 September 2027**. | [1] |
| E-reporting (sales to individuals) | Same dates as issuing. | impots.gouv.fr FAQ [19], seen as a search extract only |
| **VAT-exempt training** | Operations exempt under articles 261 to 261 E CGI are **excluded from e-reporting** and do not require a VAT invoice. We infer that they are also outside e-invoicing, which depends on that duty to invoice. | [5] §20, BOFiP of 30/09/2026 |
| When training is exempt | Private bodies need an attestation (form 3511-SD). It covers their continuing vocational training only; other sales are taxed normally. | [6] |
| Public customers | Invoices go through Chorus Pro, already today. | [1] |
| Payment terms between businesses | 30 days by default, 60 days from the invoice at most if agreed (or 45 days end of month). Late penalties at least 3 times the legal rate. | [7] |

So, **to confirm with the accountant**:

- **With the attestation**, training sales look outside the reform. The academy must still be able to *receive*
  e-invoices, and still gives customers an invoice (a note is required for services to individuals above 25 € [1]).
- **Without it**, training is taxed and every sale to a company must go through an approved platform from
  September 2027; sales to individuals must be reported.
- Other sales by the academy may be in scope in both cases.

**Do now, whatever tool is chosen:** if the academy's company already exists and is VAT-registered, it should already
have chosen a platform to receive invoices (since 1 September 2026).

## Invoicing options compared

Vendors' own pages, 2026-12-28, prices without VAT. Example year: 100 invoices of 900 €. Card fees are the same in
every option and shown further down.

| | A. Dedicated tool with an API | B. Stripe Invoicing + approved platform | C. Our own invoices + API-only platform |
|---|---|---|---|
| Example | Pennylane Essentiel [8], Abby Plus [9], Qonto [10] | Stripe Invoicing [11] + Billit [12] or another app | Spike code + Super PDP [13] |
| Tool cost for the example year | Pennylane 288 €; Abby 180 €; Qonto from 108 € (Basic, billed yearly) | Stripe 0.4 % = 360 €, + Billit from about 83 € | Minimum billing 10 € |
| Who guarantees numbering, mentions, credit notes | The tool | Stripe numbers per account; French mentions are ours to configure | **We do**, for as long as the site lives |
| Transfers and purchase orders | Yes, same tool | Yes, but every invoice paid costs 0.4 % | Built in the spike |
| E-invoicing | Included, each presents itself as an approved platform | **Not by Stripe itself** [14]; a third-party app does it | The platform does it; we build the exchange |
| Usable by staff and the accountant without us | Yes | Partly | No |
| Main risk | One more provider; no test environment found except at Qonto | Two providers for one invoice | Tax rules become our maintenance |

What the API pages show:

- **Pennylane:** creates draft or final invoices and credit notes, sends e-invoices. API from the Essentiel plan.
- **Abby:** create, finalize (the number is given then), mark paid, credit note. API from the Plus plan. Whether it
  suits the academy's legal form was not checked.
- **Qonto:** creates client invoices on every plan, and has a sandbox. It is first a bank account: interesting only if
  the academy banks there.
- No idempotency key was found in Abby's documentation. Our job must therefore look for an existing invoice before
  creating one. A repeated draft has no number, so it leaves no trace in the sequence.
- Not usable for a decision: Sellsy (contradictory prices, per user), Invopop Pro (500 € a month [15]), Iopole (page
  unreadable), Dolibarr (free, but one more server application to host and update).

**Why A.** It costs about 15 to 25 € a month, and moves numbering, credit notes and tax changes to a product the staff
and the accountant can use. Option C is the cheapest on paper, but one day of developer time a year already costs more
than the subscription. Option B costs more and still needs a second provider.

**Not verified:** the official list of approved platforms was unreachable, so each « plateforme agréée » claim comes
from the vendor. Check the chosen one on impots.gouv.fr before subscribing.

### Payment fees (Stripe France [16])

| Method | Fee | On a 900 € order |
|---|---|---|
| Standard European card | 1.5 % + 0.25 € | 13.75 € |
| Premium European card | 2.8 % + 0.25 € | 25.45 € |
| SEPA debit | 0.35 € (failed payment: 3.50 €) | 0.35 € |
| Transfer through Stripe, reconciled automatically | 0.5 %, at most 5 € | 4.50 € |
| Transfer to the bank account, recorded by staff (built here) | none from Stripe | 0 € |

No monthly fee. The original fee is not returned when a card payment is refunded.

## Individuals buying training for themselves

The Labour Code (articles L6353-3, -5 and -6 [17]), for a person who trains « à titre individuel et à ses frais »:

- a written contract comes before the final registration and before any payment;
- they may withdraw within 10 days of signing. Secondary sources give 14 days for contracts signed online;
- no money may be asked before that period ends, then **30 % of the price at most**; the rest is paid in instalments
  as the training proceeds.

Proposed default, **to confirm with a lawyer**: companies pay online, by transfer or on a purchase order, as built
here. An individual orders without paying, signs the contract, and receives a payment link once the period is over, for
30 %, then links for the balance. This adds contracts, delays and part payments to M7. The spike does not cover them.

## Limits met

| Limit | Effect | Proposed handling |
|---|---|---|
| Payload stores numbers as `numeric`, not as integers. | The database would accept fractions of a cent. | Validation plus a hand-written `CHECK` in the migration, as in the spike. |
| Payload has no row lock or gapless counter. | Needs a little SQL inside Payload's transaction. | One small helper (`transaction.ts`). It uses the adapter's internal `sessions`: re-check at each Payload upgrade. |
| Stripe's order of delivery is not guaranteed and its timestamps are to the second [18]. | Dates cannot decide the order. | State rules that give the same result in any order. |
| One payment page per order, valid 24 h. | After that the order is cancelled and the customer orders again. | Acceptable at launch. |
| A payment whose order is already closed for another reason. | Marked paid and enrolled, even if the session is full or cancelled. | Decide with seat booking (M6/M7): refund or waiting list. |
| The admin host also answers `/api/webhooks/*`. | Harmless (signature required), but wider than needed; the hooks host has no local name. | Restrict it to the hooks host in M7. |
| Payload's job errors print the job's input in the log. | Fine here: the input is only an id. | Keep personal data out of job inputs. |
| Not built | Refunds, credit notes, taxed sales, promo codes, order pages, emails, instalments, drawing the PDF in the worker. | M7. |

## Estimate for the real thing

Developer-days for one developer who knows the code base, including tests, review fixes and French copy. **These are
judgement, informed by the spike, not measurements.**

| Work | Days |
|---|---|
| Orders, Checkout, webhook, job, reusing the spike's design | 3–4 |
| Order pages for the customer, admin screens for staff | 4–5 |
| Transfers and purchase orders with staff actions and reminders | 2–3 |
| Invoicing tool: customers, invoices, credit notes, payments, retries | 4–6 |
| Refunds, partial refunds, disputes | 2–3 |
| Real Stripe tests, both accounts, recette | 1–2 |
| **Total for companies** | **16–23** |
| Individuals: contract, delay, 30 % then instalments | + 5–8 |

Assumptions: one VAT status; one invoicing tool; catalogue and seat booking exist (M6); the LMS offers a « give
access » function; Stripe accounts ready; no subscriptions. Taxed **and** exempt sales together add 1–2 days.

## Effort compared with the 2-day cap

An AI agent did the code, tests, research and this report in a single session on 2026-12-28, of about 45 minutes from start
to report, waiting time included. No human developer-days were spent before review, so the 2-day human cap was not
tested and this duration must **not** be used to estimate M7.

## Decisions and questions

Supervisor, 2026-12-28: continue with the defaults below, simulated until the real accounts and answers exist
(ADR-011 update). The questions are gathered for the PO in [`po-legal-brief.md`](po-legal-brief.md).

| # | For | Question | Provisional default |
|---|---|---|---|
| 1 | Accountant | Does the academy hold, or will it request, the training VAT attestation? Exact wording on invoices? | Exempt, wording as in the sample |
| 2 | Accountant | Are exempt training sales outside e-invoicing, as we infer? Which tool do they use themselves? | Yes; Pennylane Essentiel |
| 3 | PO | Has the company chosen a platform to *receive* e-invoices? | To do now |
| 4 | Lawyer / PO | Payment by individuals: 10 or 14 days, 30 %, instalments? | No online payment by individuals at launch |
| 5 | PO | Places on a purchase order: at acceptance or after payment? | At acceptance |
| 6 | PO | Payment terms offered to companies? | 30 days, 60 at most |
| 7 | PO | When will the two Stripe accounts be created? | Before M5 (association) and M7 (academy) |

## Sources (all checked 2026-12-28)

1. Invoice rules and mentions (verified by the site 07/08/2026): <https://entreprendre.service-public.gouv.fr/vosdroits/F23208>
2. Declaration number wording: <https://code.travail.gouv.fr/code-du-travail/l6352-12>
3. BOFiP 23/09/2026, mentions the VAT recodification: <https://bofip.impots.gouv.fr/bofip/15102-PGP.html/identifiant=BOI-RES-TVA-000272-20260923>
4. Preparing for e-invoicing (07/08/2026): <https://entreprendre.service-public.gouv.fr/vosdroits/F39785>
5. BOFiP 30/09/2026, scope of e-reporting: <https://bofip.impots.gouv.fr/bofip/13898-PGP.html/identifiant=BOI-TVA-DECLA-20-30-50-10-20260930>
6. BOFiP, exemption of vocational training (16/10/2019, still in force): <https://bofip.impots.gouv.fr/bofip/943-PGP.html>
7. Payment terms and penalties (07/08/2026): <https://entreprendre.service-public.gouv.fr/vosdroits/F23211>
8. Pennylane: <https://www.pennylane.com/fr/tarifs/small>, API <https://pennylane.readme.io/>
9. Abby: <https://abby.fr/tarifs/>, API <https://docs.abby.fr>
10. Qonto: <https://qonto.com/fr/pricing>, API <https://docs.qonto.com>
11. Stripe Invoicing prices: <https://stripe.com/fr/invoicing/pricing>
12. Billit: <https://www.billit.eu/en-int/pricing/> (6.90 € a month for 25 documents a month, billed yearly; French status not stated)
13. Super PDP: <https://www.superpdp.tech/tarifs>
14. Stripe on e-invoicing: <https://docs.stripe.com/invoicing/e-invoicing>
15. Invopop: <https://www.invopop.com/pricing>
16. Stripe France prices: <https://stripe.com/fr/pricing>, <https://stripe.com/fr/pricing/local-payment-methods>
17. Labour Code: <https://code.travail.gouv.fr/code-du-travail/l6353-3>, [-5](https://code.travail.gouv.fr/code-du-travail/l6353-5), [-6](https://code.travail.gouv.fr/code-du-travail/l6353-6)
18. Stripe webhooks: <https://docs.stripe.com/webhooks>; fulfilment: <https://docs.stripe.com/checkout/fulfillment>; stripe-mock: <https://github.com/stripe/stripe-mock>
19. impots.gouv.fr FAQ (not readable that day): <https://www.impots.gouv.fr/sites/default/files/media/1_metier/2_professionnel/EV/2_gestion/290_facturation_electronique/faq---fe_je-decouvre-la-facturation-electronique.pdf>

Official list of approved platforms, to check once the site is back:
<https://www.impots.gouv.fr/je-consulte-la-liste-des-plateformes-agreees>

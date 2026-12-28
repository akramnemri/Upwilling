# ADR-011 — Payments: Stripe, two separate accounts (academy and association)

- Status: Accepted
- Date: 2026-10-18
- Source: `docs/ai/01_ARCHITECTURE.md` §3, §14

## Context

The academy (company) and the association (loi 1901) are two legal entities. Their revenue must never mix.

## Decision

- Two Stripe accounts. Keys per tenant in environment variables
  (e.g. `STRIPE_SECRET_KEY__UPWILLING`, `STRIPE_WEBHOOK_SECRET__CAREERBOOST`), never in the database.
- Stripe Checkout (hosted); no card data on our servers.
- Webhooks at `hooks.upwilling.fr/api/webhooks/stripe/<tenant>`: verify signature, store the event with a
  unique constraint on its Stripe ID, acknowledge, process in a job, idempotently.

## Consequences

- The tenant determines which Stripe account is used; a wrong mapping is a financial and legal error,
  so it is covered by tests.
- Creating the Stripe accounts is a human action.

## Revisit when

No foreseen trigger.

## Update 2026-12-28 — Task 4.2: provisional defaults, simulated until the real accounts exist

Supervisor's decision after the Essai 6 report: the accountant's, lawyer's and PO's answers are not available, so work
goes on with the report's defaults, on simulated accounts. The questions are collected in
`docs/phase0/po-legal-brief.md`. Everything below is provisional.

- D1 **Same code, other address.** The application always uses the official `stripe` package and always checks webhook
  signatures. Until real accounts exist it talks to a small **Stripe simulator**, as it talks to Mailpit instead of
  Brevo. The simulator answers « create a Checkout session », shows a page with the outcomes (pay, refuse, delayed
  payment accepted or refused, abandon, send twice), and sends signed webhooks. The spike proved that the package
  accepts another address and that locally signed events pass the real check.
- D2 **Plugging in** = replacing the secret key and webhook secret of each site and removing the simulator's address.
  No code change is expected; Stripe's own test mode then checks what a simulator cannot (`essai-6.md`, « What remains
  unproven »).
- D3 **Invoices** go through one small interface (issue, credit note, mark paid, get the PDF). First implementation:
  simulated, from the spike's numbering and PDF, each page marked « SPÉCIMEN — sans valeur ». The real tool
  (default: Pennylane) replaces it.
- D4 **Legal choices are settings**, per legal entity, in one place: VAT status and wording, payment terms, withdrawal
  delay (14 days), first payment cap (30 %), online payment by individuals (off).
- D5 **Production refuses the simulation.** It does not start with a simulator address or a Stripe test key, and it
  sells nothing for an entity whose legal settings are not marked as confirmed. A default can never reach a real
  customer or a real invoice.
- First needed by Task 5.5 (membership, association account), then Milestone 7 (academy).

Built the same day (`docs/modules/commerce.md`), with these precisions:

- D1, D2, D4 and D5 are in place. D3 is the interface only, until Task 7.4.
- The simulator is a script for a developer's computer, not a container: recette gets one, or Stripe's test mode, when a
  page of the site sells something (Task 5.5).
- D5 also covers events: production refuses a test event, every other environment a live one.
- Webhooks are answered on the hooks host only; the admin host refuses them. The site in the address chooses which secret
  is checked, and the signature proves the account: this is the one place where the host does not give the site.
- We keep the facts read from an event, not Stripe's raw event (01 §10), which holds the customer's name and address.
- Only a super admin changes the legal settings, and validating them requires saying who did, and when.

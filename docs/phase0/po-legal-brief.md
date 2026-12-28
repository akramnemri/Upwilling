# Legal and accounting questions for the PO

- Prepared 2026-12-28, to present at the decision session (Task 4.3) or earlier.
- **Purpose:** one list of every legal, tax or accounting point the project is waiting on. Until each is answered, the
  team builds with the default shown (supervisor, 2026-12-28), on simulated accounts and invented data.
- **This is not legal advice.** The defaults are working assumptions made by developers. Each must be confirmed by the
  person named before the site sells or publishes anything for real.
- Sources and details: [`essai-6.md`](essai-6.md) (payments), [`ADR-006`](../decisions/ADR-006-accounts-sessions.md)
  (accounts), [`ADR-011`](../decisions/ADR-011-payments-two-stripe-accounts.md) (simulation).

## Start with these three

1. **Can the company receive electronic invoices?** (question 1) Mandatory since 1 September 2026 for a VAT-registered
   company. It concerns the company today, not the website.
2. **Does the academy have the VAT attestation for training?** (question 2) It decides prices, invoices and whether the
   e-invoicing reform applies. If a request is needed, the administration has three months to answer.
3. **Who are the accountant and the lawyer we may ask?** Most lines below are theirs to confirm, not the PO's.

## A. Accountant

| # | Question | Our default | If the answer is different |
|---|---|---|---|
| 1 | Has the company chosen an approved platform (« plateforme agréée ») to receive e-invoices? | None: nothing to build | Nothing changes on the site. The company must act now. |
| 2 | Does the academy hold the training VAT attestation (form 3511-SD)? If not, will it ask for it? | Yes: training sold without VAT | 20 % VAT to add or absorb in every price, and e-invoicing to companies from 1 September 2027. 1–2 more developer-days. |
| 3 | Exact exemption wording on invoices, now that VAT rules are moving to a new code (CIBS)? | « Exonération de TVA, article 261-4-4° a du CGI » | One text to change |
| 4 | With the exemption, are training sales outside e-invoicing, as we understand? | Yes | The invoicing tool chosen in question 6 covers it |
| 5 | Will the academy sell anything other than training (rooms, books, advice)? | No | Those sales carry VAT: a second case on invoices |
| 6 | Which invoicing or accounting tool do you use, and can the site connect to it? | Pennylane Essentiel, 24 € HT a month | We connect to yours instead. The choice is best made before Task 7.4. |
| 7 | Invoice numbers: one continuous series per legal entity, never restarting each year? | Yes (`F-000001`…) | Set in the tool |
| 8 | Is the sample invoice ([PDF](essai-6/facture-exemple.pdf)) complete and correct? | As drawn | Corrections listed by the accountant |
| 9 | Late-payment penalty rate and payment terms for companies? | ECB rate + 10 points, 40 € indemnity; 30 days, 60 at most | Settings to change |

## B. Lawyer

| # | Question | Our default | If the answer is different |
|---|---|---|---|
| 10 | A person paying for their own training: may the site take any money at the order? The Labour Code (L6353-5, -6) forbids it for 10 days after signing, then allows 30 % at most. | No online payment by individuals at launch: they send a request | Online payment can open to them. Contract, delay and instalments are about 5–8 developer-days. |
| 11 | Is the delay 10 days, or 14 for a contract signed online? | 14, the safer one | One setting |
| 12 | Terms of sale, training contract and company agreement: who writes them? | Placeholder pages, not published | Texts to insert |
| 13 | May the academy and the association share one user account, being two legal entities? | One login and basic profile; orders and memberships visible to their own entity only | Separate accounts: a significant change, so the sooner the better |
| 14 | Privacy notice for both sites, including Cloudflare's anti-robot check on forms? | Visible placeholder | Text to insert |
| 15 | How long do we keep contact messages and volunteer applications? | 12 months | One setting |
| 16 | May volunteers send a CV through the site? | No CV upload | A private storage and its own retention rule |

## C. PO

| # | Question | Our default | If the answer is different |
|---|---|---|---|
| 17 | Legal details of both entities: name, legal form, address, SIRET, VAT number, training declaration number | Invented values, never in production | Values to enter |
| 18 | When can the two Stripe accounts be opened, by each entity's legal representative? | Simulated payments | See « What we need to switch to real payments » |
| 19 | On a company's purchase order, is the place given at acceptance or after payment? | At acceptance | One rule to change |
| 20 | Membership categories and amounts (association) | Invented amounts | Values to enter |
| 21 | Can the association issue tax receipts for donations? Confirm with its accountant. | No: an ordinary receipt only | Receipt model to add |
| 22 | Academy: who is the contact for people with disabilities, and what does the site say about access and adapted training? | Placeholder page | Text to insert |
| 23 | Academy: which results indicators to publish, for which period and trainings, how calculated, updated how often? | Placeholder page, no figures | Text and figures to insert |

## What we need to switch to real payments

Everything is prepared so that this is configuration, not development:

1. Answers to questions 2, 3, 8, 9, 10 and 17 (academy); 17, 20 and 21 (association).
2. The two Stripe accounts, opened by the legal representatives (identity papers and bank details are asked by Stripe;
   they are never sent to the developers).
3. The invoicing tool's subscription, opened by the company.
4. The published terms of sale and privacy notice.
5. One day of tests with Stripe's own test mode, then one small real payment, refunded.

## Answers

| # | Answer | By | Date |
|---|---|---|---|
| | | | |

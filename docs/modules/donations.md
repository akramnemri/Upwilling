# Donations — part of the `membership` module (Task 5.6, CB-04)

One-time donations to the association. Career Boost only: `/don` and `/don/merci` answer 404 on the academy's site. No account
needed ([ADR-031](../decisions/ADR-031-donations-without-account.md)). Payments go through `commerce`
([commerce.md](commerce.md)) and are **simulated only** until the real Stripe account exists.

Code, in `apps/web/src/modules/membership`: `donations/rules.ts` (amounts, states, checks), `services/donate.ts`,
`services/donation-order-changes.ts`, `services/unpaid-donors.ts`, `server/donation-actions.ts`.

**Not here:** the receipt and its email (second part of Task 5.6), and monthly donations (a separate, later task). Until the
receipt exists, donors get no message from us.

## Opening them

1. « Réglages du site » → « Interrupteurs » → « Dons ouverts ». Off by default, also when the settings are missing or cannot be
   read. **It stays off until the lawyer has answered** (declaring a public appeal for donations). Closing it never touches
   payments already made.
2. In production, « Réglages de vente » must be validated too (commerce), and « Informations légales » must hold the
   association's name, address and registration number, as for memberships: until then the switch cannot be saved as ticked,
   `/don` says donations are closed, and `startDonation` refuses before saving anything. A payment already made is always
   recorded.

## From the form to the donation

1. `/don`: 10, 20, 50, 100 €, or a free amount in whole euros from 5 to 1,000 €. Nothing is chosen in advance.
2. `donateAction` checks, in this order: the site (host), the values, the switch, 5 pages an hour per IP address, Turnstile, 60
   pages an hour for the whole site. The last one comes last, so that robots do not use up what everybody shares.
3. `startDonation` saves the order and the donation (« En attente de paiement ») **in one transaction**, then opens Stripe's
   page, which lives 35 minutes counted from the order. Each submission is a new donation.
4. Stripe's webhook, then the payment job. When the order's status changes, the job calls `applyOrderToDonation` (listed in
   `payload.config.ts`) in the same transaction, order locked.
5. `/don/merci` thanks and proves nothing: no name, amount or status, there or in its address.

| Order becomes                | Donation                               |
| ---------------------------- | -------------------------------------- |
| Payée                        | Reçu, even after « Abandonné »         |
| Paiement en cours            | Still « En attente de paiement »       |
| Paiement refusé / Abandonnée | Abandonné                              |

**Amounts** are digits only. `12,5`, `1 000` or `1e3` are refused rather than guessed, and so is a suggested amount together
with a free one.

**Refunds** are made by hand in Stripe's Dashboard. The site does not learn of them: the donation still says « Reçu ».

**No tax promise:** the page says that no tax receipt is given. Never write a percentage or « déductible » there without the
association's accountant.

## Who can do what

|                  | Visitor, account, trainer, editor, academy staff | Career Boost manager | Super admin |
| ---------------- | ------------------------------------------------ | -------------------- | ----------- |
| Give             | yes                                              | yes                  | yes         |
| Read the list    | no                                               | yes                  | yes         |
| Write a donation | no                                               | no                   | no          |

The list (« Dons ») shows the date, the amount and the state. Name and email are in « Ventes » → « Commandes », under the same
reference.

## Personal data

Durations are **provisional: PO, accountant to confirm**.

| Data                  | Purpose                            | Kept                                                                           |
| --------------------- | ---------------------------------- | ------------------------------------------------------------------------------ |
| Donor's name, email   | Payment, accounting, later receipt | On the order only. Paid: 10 years. Never paid: 30 days                         |
| Donation              | What the association received       | No personal data. Kept with its order                                          |
| Visitor's IP address  | Limits, anti-bot check             | Not stored with the donation: hashed in the rate limits, sent to Cloudflare    |

- The worker erases once a day (`eraseUnpaidDonors`), so up to a day late, only orders « Paiement refusé » or « Abandonnée »,
  under their lock. A payment that arrives later is still recorded, without a name.
- **An order still « En attente de paiement » or « Paiement en cours » after 30 days is not erased**: it may have been paid
  without our knowing (webhook lost), or Stripe failed when the page was opened. The worker logs a warning each day
  (`donation.eraseUnpaidDonors`): look for the order in Stripe.
- A person's request: commerce's `exportOrders` and `anonymizeOrders`, by email address.
- Database backups keep erased data until they expire themselves.

## Counted events

`donation_checkout_started` and `donation_received`, `kind: one_off` ([events.md](../analytics/events.md)), only while « Mesure
d'audience » is on. Never the amount. `/don` counts as a page while donations are open; `/don/merci` never does, since it would
measure how many visitors gave.

## Trying it on your computer

Start the site, the simulator and the worker ([commerce.md](commerce.md)), then tick « Dons ouverts » in Career Boost's settings.
The page follows at the second visit, with the worker running. All local visits share one address, so five pages an hour: to
start again, empty the table `rate_limits` of your local database.

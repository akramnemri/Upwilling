# Module `membership` — joining the association (Task 5.5, CB-02, CB-03)

Career Boost only; every page answers 404 on the academy's site. Code: `apps/web/src/modules/membership`. Payments go
through `commerce` (`docs/modules/commerce.md`) and are **simulated only** until the real Stripe account exists.
The receipt (PDF and email) is a separate, later PR. Donations, in the same module: [donations.md](donations.md).

## Opening it

1. « Adhésions » → « Formules d’adhésion »: create the categories and amounts, tick « Proposée sur le site ». No
   migration creates any: a new environment sells nothing. `pnpm seed` creates invented ones, locally only.
2. « Réglages du site » → « Interrupteurs » → tick « Adhésions ouvertes ». Off by default, also when the settings are
   missing or cannot be read. Closing it never touches memberships or payments already made.
3. In production, « Réglages de vente » must be validated too (commerce).

## From the form to the membership

1. `/adhesion`: a logged-in person chooses a plan, gives the payer's name and declares being an adult.
2. `startMembership` saves the membership (« En attente de paiement ») and its order **in one transaction**, then opens
   Stripe's page. The amount comes from the plan in the database. The same request reopens the same page.
3. Stripe's webhook, then the payment job. When the order's status changes, the job calls `applyOrderToMembership`
   (listed in `payload.config.ts`, so `commerce` never imports this module) in the same transaction, order locked.
4. `/compte/adhesion` shows the result. The address the person comes back to proves nothing and changes nothing.

| Order becomes                | Membership                                     |
| ---------------------------- | ---------------------------------------------- |
| Payée                        | Active, or « à rembourser » (below)            |
| Paiement en cours            | Still pending; no other payment can be started |
| Paiement refusé / Abandonnée | Annulée (the person can start again)           |

**Period:** whole days in Paris, from the payment. 12 months from 28 December 2026 ends on 27 December 2027 included;
from 29 February, on 28 February. **Renewal:** possible in the last 30 days, never automatic, follows on without a gap.
It extends the membership that ends last (`lastToEnd`), which may be a renewal that has not started yet.

## Two payments for one membership

A payment page lives 24 hours, so somebody may change their mind and still pay the first page.

- Choosing something else closes the first page at Stripe. If it was already paid, no second page is opened.
- If Stripe does not answer, the change goes through. Should both be paid, the first one recorded gives the membership,
  and the other is marked **« À rembourser »**: it neither activates nor extends anything. Same for a payment whose
  account was deleted meanwhile.
- A late payment with no other active membership is given normally.

Managers find them in « Adhésions », filter « À rembourser ». **Nothing is refunded automatically**, and the mark cannot
be cleared yet: refund in Stripe's Dashboard (PO question).

**Rule: nobody changes a person's memberships without their lock** (`lockMember`), taken after the order's lock, never
before. Two payments of one person are two orders: the order's lock alone would let both activate. The database adds its
own limits: one pending membership per person, one active first membership, one active renewal per membership.

## The end

A membership whose last day has passed is treated as ended wherever it is read. The worker records it once a day
(`expireMemberships`), so that the managers' list says so too: a stopped worker never extends a membership.

## Not counted yet

`membership_checkout_started` and `membership_activated` ([events.md](../analytics/events.md)) are not recorded. A new event
name needs a migration, and their `plan` property needs a fixed list of keys, while managers create the plans freely.

## Who can do what

|                           | Visitor | Account | Editor, academy staff | Career Boost manager | Super admin |
| ------------------------- | ------- | ------- | --------------------- | -------------------- | ----------- |
| Read the plans on sale    | yes     | yes     | on the site           | yes                  | yes         |
| Read and write every plan | no      | no      | no                    | yes (no deletion)    | yes (same)  |
| Read memberships          | no      | own     | own                   | all                  | all         |
| Write a membership        | no      | no      | no                    | no                   | no          |

## Personal data

| Data                                     | Purpose                 | Kept                                                                                       |
| ---------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| Link to the account, plan, dates, amount | Knowing who is a member | Paid: 10 years with its order. Never paid: 12 months. **PO to confirm; not automated yet** |
| Payer's name and email                   | Payment, receipt        | On the order only (commerce)                                                               |

The declaration of age is required, not stored. `exportMemberships` and `anonymizeMemberships` answer a person's request,
together with commerce's functions.

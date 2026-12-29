# Module `membership` — joining the association (Task 5.5, CB-02, CB-03)

Career Boost only; every page answers 404 on the academy's site. Code: `apps/web/src/modules/membership`. Payments go
through `commerce` (`docs/modules/commerce.md`) and are **simulated only** until the real Stripe account exists.
Receipts: ADR-030. Donations, in the same module: [donations.md](donations.md).

## Opening it

1. « Adhésions » → « Formules d’adhésion »: create the categories and amounts, tick « Proposée sur le site ». No
   migration creates any: a new environment sells nothing. `pnpm seed` creates invented ones, locally only.
2. « Réglages du site » → « Interrupteurs » → tick « Adhésions ouvertes ». Off by default, also when the settings are
   missing or cannot be read. Closing it never touches memberships or payments already made.
3. In production, « Réglages de vente » must be validated too (commerce), and « Informations légales » must hold the
   association's name, address and registration number: until then the switch cannot be saved as ticked, `/adhesion`
   says joining is closed, and `startMembership` refuses. A payment already made is always recorded, with its receipt.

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

## The receipt

One per paid **order**, in `receipts`, with a `kind`: `membership` or `donation`, in one series of numbers
([donations.md](donations.md)); `findSubject` in `services/receipts.ts` is the place that knows what an order was for.

1. The transaction that activates a membership queues `issueReceipt` (order id). An order « à rembourser » queues
   `refundNotice` instead: an email with the amount and the order reference, no receipt, no number.
2. `issueReceipt` gives the next number of the year (`CB-2026-0001`, year in Paris at the time of issue), draws the PDF, saves
   both with the text printed, and queues `receiptEmail`: all in one transaction, under one lock. Running it again does
   nothing. A failure gives the number back.
3. `receiptEmail` sends the PDF and saves `emailedAt`. A retry sends the same receipt. Only a crash between the mail server's
   answer and that save could send it twice.
4. Daily, the worker queues again a receipt missing for more than an hour, and an email that has not left (for one week).

An issued receipt never changes, whatever happens to the plan, the settings or the account. Nobody can write or delete
one, and nothing deletes them automatically (10 years, provisional). A mistake needs a developer.

Download: `/compte/adhesion/recu/<id>` for the member, « Aperçu » in the admin for managers (`/api/receipts/<id>/pdf`).
Anything else is the same empty 404. The API never returns the file itself.

If receipts are missing: look for `issueReceipt` or `receiptEmail` in « Tâches de fond » (super admins), then the worker's logs.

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
| Read or download receipts | no      | own     | own                   | all                  | all         |
| Write a receipt           | no      | no      | no                    | no                   | no          |

## Personal data

| Data                                     | Purpose                 | Kept                                                                                       |
| ---------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| Link to the account, plan, dates, amount | Knowing who is a member | Paid: 10 years with its order. Never paid: 12 months. **PO to confirm; not automated yet** |
| Payer's name and email                   | Payment, receipt        | On the order (commerce), and on the receipt below                                          |
| Receipt: payer's name, plan, amount, PDF | Proof of payment        | 10 years, name included, even if the account is deleted. **PO to confirm; not automated**  |

The declaration of age is required, not stored. `exportMemberships` and `anonymizeMemberships` answer a person's request,
together with commerce's functions.

The academy may ask whether an account is a member, for its member rate (`isActiveMember`, Task 7.2): only when the person ticks the
box that says so, and it gets a yes or a no.

# Company requests and appointments (`forms` module)

Task 6.3 (AC-07, AC-17), 2026-12-28. Academy only. Code: `apps/web/src/modules/forms`. What every public form shares
(anti-bot, limits, switch, duplicates, notification) is in [modules/forms.md](modules/forms.md).

**Fields, steps and texts are PROVISIONAL**: the PO was unavailable, so each is a reversible default.

## Company request (`/formation-entreprise`)

- Every training page links to the form with that training selected (`?formation=<slug>`). The list holds the published
  trainings, and « Autre besoin ». The server refuses any other training.
- The request is a message of kind `inCompanyRequest` in « Messages reçus ». The academy's contact address gets an email
  with its number only.

### Steps

| Step (`requestStatus`)     | Next                                | « Suivi » becomes |
| -------------------------- | ----------------------------------- | ----------------- |
| Nouvelle (`new`)           | Devis envoyé, Refusée               | Nouveau           |
| Devis envoyé (`quoteSent`) | Acceptée, Refusée, back to Nouvelle | En cours          |
| Acceptée (`accepted`)      | back to Devis envoyé                | Traité            |
| Refusée (`refused`)        | back to Devis envoyé or Nouvelle    | Traité            |

The steps have their own field because the shared `status` moves freely and its values mean nothing for a quote. « Suivi »
is computed from the step, so the two never disagree and one filter still finds everything left to handle. The rule is in
`company-requests.ts` and is applied at every save, whoever saves. Going back one step corrects a mistake: nothing (email,
invoice) follows from a step yet. The quote itself is written and sent outside the application.

### Who can do what

Managers of the academy and super admins read requests, move them and delete them. The academy's editors keep the other
messages but do not see requests; the association's staff, trainers, public accounts and visitors see none. Nobody can
rewrite what the company sent.

### Personal data

| Field                                 | Purpose            |
| ------------------------------------- | ------------------ |
| Name, email address, phone (optional) | Answer the request |
| Company                               | Address the quote  |
| Training, number of people, need      | Prepare the quote  |

Retention, export and erasure are those of the other forms: deleted 12 months after reception, whatever the step. Erasure
also empties the company's name, which can be a person's; the training and the number of people stay, for counting.

## Appointment

« Lien de prise de rendez-vous » in the academy's site settings: an https address of any booking tool. When it is filled
in, `/contact` on the academy shows « Prendre rendez-vous ». It is a plain link: nothing is embedded, no data is sent,
and visitors book under that tool's own privacy terms. The association's site never shows it.

## Questions for the PO

1. Are the fields right (company number, address for the quote, dates, place)? Today the need is one free text.
2. Are the four steps enough? Is a refusal by the academy the same as one by the company?
3. Should editors handle requests too? Today managers only.
4. Is 12 months right for a request that became a contract? The contract and the quote are kept elsewhere.
5. Which booking tool, and what must the privacy notice say about it?
6. Is 500 people a sensible maximum? Are the texts right?
7. Should the company get a confirmation email? None today, like the other forms.

## Not here

- The event `company_request_received` ([analytics/events.md](analytics/events.md)): the analytics module comes with
  Task 5.8.
- Quotes and invoices (M7), agenda integration (later).

# Training catalogue (`catalog` module)

Task 6.1 (AC-01, AC-02, AC-22), 2026-12-28. Code: `apps/web/src/modules/catalog`, pages `/formations`,
`/formations/<slug>` and `/formateurs/<slug>` on the academy site. The association's hosts answer 404 and its staff
have no access to the collections.

**The field list and the vocabulary below are PROVISIONAL**: the PO was unavailable, so each is a reversible default.

## Trainings (`trainings`)

| Field | Rule |
|---|---|
| `title`, `slug`, `summary` | Required. Slug unique within the site; summary 300 characters at most. |
| `theme`, `level`, `format` | Required, one value each, from the lists in `definitions.ts`. |
| `durationHours` | Required, by half hours. |
| `priceExclTaxCents` / `onQuote` | Exactly one: an integer in cents of euro, excluding tax, or « Sur devis ». A free training (0 €) is refused. |
| `objectives`, `programme`, `prerequisites` | Required, simple formatted text. |
| `trainer` | Optional. Shown only while that person's profile is published. |

Drafts may be incomplete; the rules apply when publishing.

## Trainer profiles (`trainer-profiles`)

`name`, `slug`, `headline`, `expertise`, `bio`. Separate from login accounts, with no link to them. Every field is
public once published, so contact details, contracts and qualification documents must never be added here.

- Purpose of the personal data: present the academy's trainers to visitors.
- Retention (proposed, to be validated): while the person teaches for the academy. Unpublishing removes the profile
  from the site; deleting it (managers) also deletes its version history. The cached page follows after the
  worker's refresh, one hour at most. Backups follow their own retention (ADR-026).

## Questions for the PO

1. Is the field list right (for example: audience, assessment method, accessibility, certification)?
2. Which themes, levels and formats? Changing the lists needs a developer and a migration; if they change often, themes
   should become a collection.
3. VAT wording next to the price: the site shows « [À confirmer par le PO] Mention relative à la TVA ».
4. Can a training have several formats, or several trainers? One of each today.
5. Trainer photos: not included; public sites do not serve uploaded media yet (R2, ADR-008).
6. How is a trainer's agreement to publication recorded? Today the admin only reminds staff to ask for it.

## Not here

Sessions and seats ([sessions.md](sessions.md)), requests (6.3), orders and payment (M7), navigation from the CMS (5.2): the catalogue
pages show a reduced header and footer, because the academy's other links point at a home page that does not exist yet.

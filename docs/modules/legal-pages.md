# Legal and regulatory pages (Tasks 5.2 and 6.4, AC-15)

Each site always answers at the addresses below. Until an editor publishes a page at the same address, visitors see a
template: headings, the details from « Réglages des sites », and « [À compléter : …] » for everything else. The
application never contains legal wording, commitments or figures: people supply and validate them.

| Address                          | Academy | Association |
| -------------------------------- | ------- | ----------- |
| `/mentions-legales`              | yes     | yes         |
| `/confidentialite`               | yes     | yes         |
| `/cookies`                       | yes     | yes         |
| `/conditions-generales-de-vente` | yes     | 404         |
| `/accessibilite-handicap`        | yes     | 404         |
| `/indicateurs-de-resultats`      | yes     | 404         |

- **Replace a template:** create a page with the same « Adresse » and publish it. Unpublishing it brings the template back.
- **Privacy page:** `/confidentialite` also shows the button that refuses the audience measurement, below the template or the
  published page ([analytics](analytics.md)).
- **Search engines:** a template is `noindex` and absent from the sitemap; the published page is in it.
- **Footer:** the links to these pages always show, whatever « Navigation » contains.
- **Code:** `modules/content/legal-pages.ts` (addresses per site, headings), shown by `(frontend)/[slug]/page.tsx`. The
  addresses are not reserved, since editors must be able to use them.

## Provisional choices, for the PO

- The headings, the footer labels and the three academy addresses.
- `/accessibilite-handicap` is about welcoming people with disabilities in training. A statement about the website's own
  digital accessibility would be another page.
- The results indicators are written by hand. Computing them from the site's data is DA-07, later.

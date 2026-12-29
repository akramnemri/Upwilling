# CNIL self-assessment: audience measurement without consent (DRAFT)

Draft of 2026-12-28, before any code. **This is our own assessment. It is not legal advice, and the CNIL has
not certified or validated anything.** The PO validates it, with a lawyer or data protection officer if they have one.
Until then, no public site measures its audience.

Related: [ADR-028](../decisions/ADR-028-analytics-own-counters.md), [events](events.md), [plan for Task 5.8](plan-5.8.md).

## Result in short

We count page views in our own database: one number per site, page and day, and separately one per site, referrer domain
and day. **No row describes a visit or a visitor**, and reports are rounded to the nearest ten.

As we read the CNIL's criteria, this design can meet the technical ones. That must be proven on the real
application, and the points marked **Open** below belong to the PO. The price: no unique visitors, visits, bounce rate,
duration, device or country.

## Sources (read on 2026-12-28)

- **[C1]** CNIL, [Cookies : solutions pour les outils de mesure d'audience](https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience), page dated 4 July 2025.
- **[C2]** CNIL, [Outil d'auto-évaluation](https://www.cnil.fr/sites/default/files/2025-07/outil_d_auto-evaluation_mesure_d_audience.pdf) (PDF), July 2025, linked from C1.
- **[C3]** CNIL, [Questions-réponses « cookies et autres traceurs »](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ), questions 9 to 12.
- **[C4]** CNIL, [Lignes directrices « cookies et autres traceurs »](https://www.cnil.fr/sites/default/files/atoms/files/lignes_directrices_de_la_cnil_sur_les_cookies_et_autres_traceurs.pdf) (PDF), 17 September 2020, §13 and §50 to §52.

C1 and C4 give the conditions. C2 is written for tool **vendors**: it lists sufficient criteria, and C1 says a tool
outside them may still qualify if the difference is documented. The CNIL no longer lists exempt tools (C3, question 12).

"No cookies" is not enough: the rules also cover local storage and browser fingerprints (C4 §13).

## Checklist

Status: **Design** = met by the planned design, once built and tested. **Open** = not settled. Nothing is built yet, so
no row is proven.

### Main conditions

| # | The CNIL says | Our plan | Status | Validates |
|---|---|---|---|---|
| M1 | Purpose limited to measuring the site's own audience: performance, navigation problems, ergonomics, server sizing, content read (C1) | Page views only. No campaigns, conversion, A/B tests, advertising | Design | PO |
| M2 | For the publisher's exclusive account; no non-anonymous data to third parties (C1) | Our own code and database. Nothing is sent to another product | Design | Supervisor |
| M3 | Only anonymous statistics are produced (C1) | Daily totals, rounded in reports. See S5 to S7 | Design | PO |
| M4 | No linking with other processing (C1) | Counters hold no login, member or donor data. Business events are in another table, with no shared identifier | Design | Supervisor |
| M5 | No following of a person across sites or apps (C1) | No visitor identifier at all. Each site is counted separately | Design | Supervisor |

### Detailed criteria of the self-assessment tool (C2)

| # | The CNIL says | Our plan | Status | Validates |
|---|---|---|---|---|
| S1 | Minimise browser data; at most three types of event: page seen, feature used, timing | Only "page seen": the path and the referrer | Design | Supervisor |
| S2 | No import of outside data: no customer identifier, UTM or campaign identifier; referrer limited to its domain | Query strings removed; the server keeps the referrer's domain only | Design | Supervisor |
| S3 | IP address: city-level location at most, then remove at least the last byte | The counter does not use the IP address. It reaches our servers, as for any web request | Design | Supervisor |
| S3b | (not a criterion of the tool; added for transparency) | The user agent, which every browser sends, is read in memory to leave out obvious robots. It is neither stored nor logged, nor used to tell visitors apart | Built, Task 5.8b | PO |
| S4 | A fingerprint must include a site-specific part and a limited lifetime | No fingerprint | Design | Supervisor |
| S5 | Reports and exports contain anonymous statistics only; round to the nearest ten, or justify with an analysis | Rounded to the nearest ten, "fewer than 10" below that. Exact daily totals stay in the database, open to administrators of the server only | Design | PO |
| S6 | No combination of filters may isolate one user | Page and referrer are counted apart; the only filters are site, month, and page or referrer | Design | PO |
| S7 | It must be impossible to follow one user's navigation; session replay off | No row per visit, so there is no navigation to follow. No replay | Design | Supervisor |
| S8 | No tagging that collects personal data, for example from forms | No form tracking; account pages excluded; pages about a person counted without their name | Design | Supervisor |
| S9 | A processor offers an Article 28 contract, a contact point, no pooling and no reuse of data | No analytics provider. The hosting company and Cloudflare still carry the traffic of the whole site: their contracts belong to the general privacy file | **Open** (contracts) | PO |

### Information, opposition, retention

| # | The CNIL says | Our plan | Status | Validates |
|---|---|---|---|---|
| R1 | Inform users, for example in the privacy policy (C1) | A paragraph on the « Confidentialité » page: purpose, data, duration, how to object. Text written or approved by the PO | **Open** (text) | PO |
| R2 | An easy way to object where personal data is processed on the basis of legitimate interest (C3, question 10); a button or link in the privacy policy, with a lasting refusal (C2) | A button on that page. The refusal is kept in the browser's local storage, and nothing is sent afterwards. One choice per site and per browser; clearing the browser data removes it | Design | PO |
| R3 | Data kept 25 months at most (C1) | A daily job deletes numbers older than 13 months. Backups keep them until they expire too | Design | PO (duration) |
| R4 | Trackers live 13 months at most, not extended at each visit (C1) | No identifier is stored in the browser. The refusal in R2 is a preference, not a tracker of visits | Design | Supervisor |
| R5 | Review these durations regularly (C1) | Yearly review | **Open** (who) | PO |
| R6 | Watch for transfers outside the European Union (C1) | The counters stay on our server. Server location and Cloudflare to be described in the privacy file | **Open** | PO |
| R7 | GDPR still applies to audience measurement (C3, question 9; C4 §52) | Entry in each organisation's processing register; the legal basis is for the PO to decide | **Open** | PO |

The academy and the association are treated as separate data controllers, as in the [forms module](../modules/forms.md):
each needs its own notice and register entry.

## Page views next to the academy's orders (Task 7.5)

The « Parcours d’achat » screen of the academy's managers shows how often the trainings' pages were seen: the same rounded number as
in the audience report, apart from the orders. Nothing is joined, and no rate is worked out from it, because of M1 and M4. **The PO
validates this reading.** If they refuse, remove the « Avant la commande » part of that screen; nothing else depends on it.

## Why not Umami

Compared with version 3.5.1 (documentation and source code): it shows a profile and history for each visitor, uses the
full IP address in memory, stores the referrer's full address, keeps data indefinitely, and we found no rounding
option. Its settings alone cannot change that. Details and alternatives:
[ADR-028](../decisions/ADR-028-analytics-own-counters.md).

## If the PO does not accept the open points

1. **Keep measurement off.** The sites work without it. This is the state until validation.
2. **Ask for consent** with a banner before any measurement. Visitor statistics become possible, but only for people who
   accept, and need another tool.

## Business events are outside this checklist

The events recorded by our server (volunteer application, membership, donation, steps of a company's order) read nothing from the visitor's
browser for measurement. That is why we do not count them as trackers; **the PO should confirm this reading**. The GDPR
may still apply to them, so [events.md](events.md) keeps them free of identifiers.

## Sign-off

| Who | Date | Decision |
|---|---|---|
| PO, academy | | |
| PO, association | | |
| Lawyer or data protection officer (if any) | | |

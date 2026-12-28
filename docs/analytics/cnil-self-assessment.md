# CNIL self-assessment: audience measurement without consent (DRAFT)

Draft of 2026-12-28, before any installation. **This is our own assessment. It is not legal advice, and the CNIL has
not certified or validated anything.** The PO validates it, with a lawyer or data protection officer if they have one.
Until then, no public site measures its audience.

Related: [ADR-010](../decisions/ADR-010-analytics-umami.md), [events](events.md), [plan for Task 5.8](plan-5.8.md).

## Result in short

**Umami as delivered does not meet all the CNIL's criteria, and its settings alone cannot fix that.** Four gaps:

1. It shows a profile and an activity history for each visitor (S7).
2. Its reports are neither rounded nor proven anonymous (S5, S6).
3. It keeps data indefinitely unless someone deletes it (R3).
4. It uses the full IP address and stores the full referrer (M2, S2).

**Provisional default: "page views only" mode.** The browser talks to a small relay in our application. The relay
gives Umami the page path and the referrer's domain, and replaces the IP address and user agent with the same fixed
values for everyone. Umami then sees one artificial visitor. By design this closes gaps 1 and 4, and a deletion job gap 3;
both must be proven on the real installation. Gap 2 remains **an open question for the PO**.

The price: no unique visitors, visits, bounce rate, duration, device or country. Umami still displays those figures,
but they mean nothing in this mode.

## Sources (read on 2026-12-28)

- **[C1]** CNIL, [Cookies : solutions pour les outils de mesure d'audience](https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience), page dated 4 July 2025.
- **[C2]** CNIL, [Outil d'auto-évaluation](https://www.cnil.fr/sites/default/files/2025-07/outil_d_auto-evaluation_mesure_d_audience.pdf) (PDF), July 2025, linked from C1.
- **[C3]** CNIL, [Questions-réponses « cookies et autres traceurs »](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ), questions 9 to 12.
- **[C4]** CNIL, [Lignes directrices « cookies et autres traceurs »](https://www.cnil.fr/sites/default/files/atoms/files/lignes_directrices_de_la_cnil_sur_les_cookies_et_autres_traceurs.pdf) (PDF), 17 September 2020, §13 and §50 to §52.
- **[U1]** Umami, [Metric definitions](https://docs.umami.is/docs/metric-definitions). **[U2]** [FAQ](https://docs.umami.is/docs/faq).
  **[U3]** [Sessions](https://docs.umami.is/docs/sessions). **[U4]** [Environment variables](https://docs.umami.is/docs/environment-variables).
  **[U5]** [Tracker configuration](https://docs.umami.is/docs/tracker-configuration). **[U6]** [Exclude my own visits](https://docs.umami.is/docs/exclude-my-own-visits).
- **[U7]** Umami source code, tag [v3.5.1](https://github.com/umami-software/umami/tree/v3.5.1): `src/app/api/send/route.ts`,
  `src/lib/collection-session.ts`, `src/lib/detect.ts`, `src/tracker/index.ts`.

C1 and C4 give the conditions. C2 is written for tool **vendors**: it lists sufficient criteria, and C1 says a tool
outside them may still qualify if the difference is documented. We found no CNIL document in the Umami documentation,
so we do the vendor's part ourselves. The CNIL no longer lists exempt tools (C3, question 12).

"No cookies" is not enough: the rules also cover local storage and browser fingerprints (C4 §13), and Umami's normal
visitor identifier is a hash of the website, the IP address, the user agent and a rotating salt (U1).

## Checklist

Status: **Design** = met by the planned design, once built and tested. **Verify** = check on the real installation.
**Open** = not settled. Nothing is installed yet, so no row is proven.

### Main conditions

| # | The CNIL says | Our plan | Status | Validates |
|---|---|---|---|---|
| M1 | Purpose limited to measuring the site's own audience: performance, navigation problems, ergonomics, server sizing, content read (C1) | Page views only. No campaigns, conversion, A/B tests, advertising. Umami's funnels, goals, UTM, attribution and revenue reports get no data | Design | PO |
| M2 | For the publisher's exclusive account; no non-anonymous data to third parties (C1) | Self-hosted; no provider receives the data. `DISABLE_TELEMETRY`, `DISABLE_UPDATES` and `PRIVATE_MODE` stop outgoing calls (U4). The relay never forwards the IP address or user agent | Verify | Supervisor |
| M3 | Only anonymous statistics are produced (C1) | See S5 to S7 | **Open** | PO |
| M4 | No linking with other processing (C1) | No login, member or donor data in Umami. Business events stay in another database, with no shared identifier. `identify()` and distinct IDs are never used | Design | Supervisor |
| M5 | No following of a person across sites or apps (C1) | One Umami website per site, a first-party address on each, no visitor identifier at all. Reports of the two sites are never combined | Design | Supervisor |

### Detailed criteria of the self-assessment tool (C2)

| # | The CNIL says | Our plan | Status | Validates |
|---|---|---|---|---|
| S1 | Minimise browser data (for example major versions only); at most three types of event: page seen, feature used, timing | Only "page seen". Umami's script also sends screen size, language and title (U7): the relay drops them, and the browser hook `data-before-send` removes them before sending | Design | Supervisor |
| S2 | No import of outside data: no customer identifier, UTM or campaign identifier; referrer limited to its domain | Query strings removed. **Umami alone would store the referrer's path and query** (U7): the relay reduces it to the domain | Design | Supervisor |
| S3 | IP address: city-level location at most, then remove at least the last byte | **Umami alone uses the full address in memory** to compute the location and the visitor hash; it does not store it (U1). The relay sends a fixed local address instead, so no location and no hash of a real person | Verify | Supervisor |
| S4 | A fingerprint must include a site-specific part and a limited lifetime | No fingerprint in this mode. If visitor counts are ever enabled: Umami's hash includes the website, and the salt can rotate daily with `SALT_ROTATION=day` (default: monthly) (U4) | Design | Supervisor |
| S5 | Reports and exports contain anonymous statistics only; round to the nearest ten, or justify with an analysis | **Umami does not clearly satisfy this**: we found no rounding option. In this mode a row is "a page was seen at this time", without a visitor. On a page with very few views, that still needs a written analysis | **Open** | PO |
| S6 | No combination of filters may isolate one user | No visitor, device, country or language to filter on; path, referrer domain and time remain. Same analysis as S5 | **Open** | PO |
| S7 | It must be impossible to follow one user's navigation; session replay off | **Umami as delivered fails**: its Sessions screen shows each visitor's profile and history (U3), and we found no setting to remove it. In this mode all views fall into one artificial visitor. Replay, heatmaps and error tracking stay off | Verify | Supervisor, then PO |
| S8 | No tagging that collects personal data, for example from forms | No custom events or form tracking in the browser; account pages excluded; pages about a person sent without their name | Design | Supervisor |
| S9 | A processor offers an Article 28 contract, a contact point, no pooling and no reuse of data | No analytics provider. The hosting company and Cloudflare still carry the traffic of the whole site: their contracts belong to the general privacy file | **Open** (contracts) | PO |

### Information, opposition, retention

| # | The CNIL says | Our plan | Status | Validates |
|---|---|---|---|---|
| R1 | Inform users, for example in the privacy policy (C1) | A paragraph on the « Confidentialité » page: purpose, data, duration, how to object. Text written or approved by the PO | **Open** (text) | PO |
| R2 | An easy way to object where personal data is processed on the basis of legitimate interest (C3, question 10); a button or link in the privacy policy, with a lasting refusal (C2) | A button on that page sets `umami.disabled` in the browser's local storage; Umami's script then sends nothing (U6, U7). One choice per site and per browser; clearing the browser data removes it. **Umami offers no button for visitors: we build it** | Design | PO |
| R3 | Data kept 25 months at most (C1) | **Umami keeps data indefinitely** (U2). A daily job deletes rows older than 13 months. Backups keep them until they expire too | Design | PO (duration) |
| R4 | Trackers live 13 months at most, not extended at each visit (C1) | No identifier is stored in the browser. The refusal in R2 is a preference, not a tracker of visits | Design | Supervisor |
| R5 | Review these durations regularly (C1) | Yearly review, and at every Umami major version | **Open** (who) | PO |
| R6 | Watch for transfers outside the European Union (C1) | Umami runs on our server. Server location and Cloudflare to be described in the privacy file | **Open** | PO |
| R7 | GDPR still applies to audience measurement (C3, question 9; C4 §52) | Entry in each organisation's processing register; the legal basis is for the PO to decide | **Open** | PO |

The academy and the association are treated as separate data controllers, as in the [forms module](../modules/forms.md):
each needs its own notice and register entry.

## If the PO does not accept the open points

In this order, all free of licence cost:

1. **Keep measurement off.** The sites work without it. This is the state until validation.
2. **Count in our own application:** one number per page and per day, no time, no visitor, small numbers hidden or
   rounded. This answers S5 and S6 better than Umami, with fewer reports. It would need a new ADR.
3. **Switch to Matomo**, the fallback in ADR-010. It would need the same assessment; we have not checked it here.
4. **Ask for consent** with a banner before any measurement. Visitor counts become possible, but only for people who
   accept.

Turning on Umami's normal visitor counting without consent is **not** a fallback: S3, S5, S6 and S7 would not be met.

## Business events are outside this checklist

The events recorded by our server (volunteer application, membership, donation) read nothing from the visitor's
browser for measurement. That is why we do not count them as trackers; **the PO should confirm this reading**. The GDPR may still
apply to them, so [events.md](events.md) keeps them free of identifiers.

## Sign-off

| Who | Date | Decision |
|---|---|---|
| PO, academy | | |
| PO, association | | |
| Lawyer or data protection officer (if any) | | |

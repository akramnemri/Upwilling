# Career Boost — review before launch (Task 5.9)

Reviewed on 2026-12-28, from `develop` at `d625b40`. The steps of the launch are in
[`docs/runbooks/launch-careerboost.md`](../runbooks/launch-careerboost.md). Nothing here was checked on a server.

## 1. Security

### Fixed in this task

| Problem                                                                                                                                | Severity                               | Fix                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| No Content-Security-Policy: text injected into a page could run as a script                                                            | Medium                                 | Set by the proxy, with a nonce for each request (`apps/web/src/lib/http/content-security-policy.ts`) |
| Any member or donor account could read, create and delete the admin's editing locks (who edits what) through the API of the admin host | Low: Cloudflare Access stands in front | People allowed in the admin only (`core/collections/editing-locks.ts`)                               |
| The worker did not know Career Boost's address: on recette and production, every membership receipt email would have failed            | High, not a security problem           | Set in both compose files; the worker now refuses to start without it                                |

A new test reads the rules of every collection (`tests/integration/access-matrix.test.ts`): a visitor writes nothing, a public
account writes only its own account and preferences. A future collection without rules fails it.

### To do

« Blocks »: the site does not open before it is settled.

| #   | Point                                                                                                                                                                                                                                           | Severity                                     | Blocks                            | Proposal                                                                                                                                                                                                                                                   | Who                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| R1  | The session cookie is set for all of `.upwilling.fr` (ADR-006). The current `upwilling.fr` site (WordPress) and `vlab` would receive the session of every member and administrator who visits them; whoever controls those servers could use it | **High**                                     | Yes                               | Until the academy opens, one session per host in `compose.production.yaml`: `AUTH_COOKIE_DOMAIN: careerboost.upwilling.fr` for `web-careerboost`, `admin.upwilling.fr` for `cms`. No code. Back to `.upwilling.fr` later only if `vlab` is trusted with it | Supervisor decides (it changes ADR-006), agent writes |
| R2  | In production, images go to R2 but the public containers have no way to show them                                                                                                                                                               | **High** (not security)                      | Yes                               | A public R2 domain. Add it to `img-src` in the Content-Security-Policy, or browsers will refuse the images                                                                                                                                                 | Supervisor: account. Agent: code                      |
| R3  | Production has no private storage for official documents: uploads are refused, so `/documents` stays empty (ADR-029)                                                                                                                            | Medium (not security)                        | If documents are wanted at launch | Private R2 bucket; otherwise remove « Documents » from the menu                                                                                                                                                                                            | PO, then supervisor and agent                         |
| R4  | `restore.sh` restores into recette only, on purpose. No procedure exists for production                                                                                                                                                         | **High**                                     | Yes                               | A separate, written procedure, tried once on an empty production stack                                                                                                                                                                                     | Agent writes, supervisor tries                        |
| R5  | No Strict-Transport-Security                                                                                                                                                                                                                    | Low at launch: Cloudflare redirects to HTTPS | No                                | After a quiet week, runbook §5                                                                                                                                                                                                                             | Agent, supervisor                                     |
| R6  | The admin has no second factor of its own, and no limit per address on its login: only the lock after 5 failures                                                                                                                                | Medium                                       | Yes: Cloudflare Access must be on | Runbook §2 step 6                                                                                                                                                                                                                                          | Supervisor                                            |
| R7  | The admin's policy does not restrict scripts: Payload's own carry no nonce                                                                                                                                                                      | Low                                          | No                                | Look again at each Payload upgrade                                                                                                                                                                                                                         | Agent                                                 |
| R8  | 5 wrong passwords lock an account for 10 minutes: somebody can keep another person locked out                                                                                                                                                   | Low                                          | No                                | Accepted: the usual price of this protection                                                                                                                                                                                                               | —                                                     |
| R9  | An account can change its own email address through the admin host's API without confirming the new one                                                                                                                                         | Low: Cloudflare Access stands in front       | No                                | Require a confirmation when the site offers this change                                                                                                                                                                                                    | Agent, later                                          |
| R10 | The deployment check asks only the academy's container whether it is ready; Career Boost's is only checked for being alive                                                                                                                      | Low                                          | No                                | Check both sites in `deploy-agent/agent.sh`. The uptime monitor covers it meanwhile                                                                                                                                                                        | Agent, later                                          |

### Looked at, nothing to change

- **Headers:** Caddy sends `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options` and
  `Cross-Origin-Opener-Policy`; it hides its name. Only the admin may frame itself.
- **Cookie:** `HttpOnly`, `Secure` outside local, `SameSite=Lax`; signing out ends the session on the server. Requests carrying it
  are accepted from our own addresses only.
- **Uploads:** staff only; images and PDFs, 10 MB; Payload checks the content, refuses unsafe SVG files and serves the others with
  a policy that blocks scripts. Official documents: PDF, 8 MB, checked again at each download.
- **Errors:** pages show a reference, never a cause; the API gives a code and a general sentence; logs hide secrets and addresses.
- **Limits per visitor:** sign-in, sign-up, password, confirmation, every form, payments; donations also for the whole site.
  Turnstile on sign-up and the public forms.
- **Hosts:** each container answers its own addresses only; `/admin`, `/api/*` and `/dev/*` are refused on the public sites.

## 2. Accessibility and speed

Production build on the laptop, synthetic content, phone (360 px) and computer (1280 px).

- **axe, all rules including best practices: no violation** on 20 pages and states: home, an ordinary page, bureau, news and one
  article, documents, contact, volunteer, membership (closed, open, signed in), donation and its thank-you page, sign-in, sign-up,
  forgotten password, account and its membership, legal notice, privacy, page not found. No page scrolls sideways. No page
  breaks its security policy. CI repeats this on the main pages (`tests/e2e/launch.spec.ts`).
- axe finds only part of the problems: a person still has to try the keyboard and a screen reader (hand test of the PR).

- **Lighthouse 13.9.1**, home, news, documents, contact, volunteer, membership, donation and sign-in, phone / computer:

|                             | Phone        | Computer     |
| --------------------------- | ------------ | ------------ |
| Performance                 | 98 to 100    | 98 to 100    |
| Accessibility               | 100          | 100          |
| Best practices              | 100          | 100          |
| Search engines              | 66 to 69     | 66 to 69     |
| Largest element shown after | 0.6 to 2.2 s | 0.2 to 0.6 s |

The search engine score is low because every address but production's says `noindex`, on purpose: measure it again on the real
site. Account pages stay `noindex` there too. The other figures come from a local server with plain images: measure those
again as well.

Fixed here:

- Payload asked every visitor's browser for its colour preference, which made it request the first page twice: about 0.6 s on a
  phone. Now the admin only (`next.config.ts`).
- The donation form sent a whole validation library to the browser; that library also tested whether `eval` was allowed, which the
  new policy refuses and reports. The checks now stay on the server (`membership/donations/validation.ts`). Same
  change for the company order form (`catalog/company-orders/validation.ts`).

### Depends on the real content

- Weight and size of the photos of the home page, and their alternative texts (required by the admin, but written by people).
- Order of the headings and wording of the links in the pages the team writes.
- PDF documents: whether they are themselves accessible (tagged, readable text rather than a scan).
- Contrast, if the PO changes the brand colours: the tokens' tests check it.

## 3. Left to change before launch

### In the admin (no code)

| Where                                                        | Today                                                                                                                                             | Who gives it                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| « Réglages des sites » → « Informations légales »            | Empty: « [À compléter : …] » in every footer and on the legal pages. **Production refuses payments while name, address or registration is empty** | PO                                           |
| « Réglages des sites » → « Adresse de contact »              | Empty in production: nobody is told when a message arrives                                                                                        | PO (an address of the organisation)          |
| « Pages » → `mentions-legales`, `confidentialite`, `cookies` | Templates with gaps, until a page is published at the same address                                                                                | PO and legal adviser                         |
| « Pages » → `accueil`                                        | None: the « under construction » page shows                                                                                                       | PO                                           |
| « Navigation »                                               | Default menu: Accueil, Actualités, Documents, Devenir bénévole, Nous contacter. Membership and donation are not in it                             | PO                                           |
| « Formules d’adhésion »                                      | None in production                                                                                                                                | PO                                           |
| « Réglages de vente » → values confirmed                     | Not confirmed: **production sells nothing**. Super administrator only                                                                             | PO and accountant, entered by the supervisor |
| « Actualités » of the academy, shown on the other site       | Do not use before the academy opens: the links would lead to the current `upwilling.fr` site                                                      | Supervisor                                   |

Switches (« Réglages des sites » → « Interrupteurs ») of a new site:

| Switch                                              | Default | Before launch                                                           |
| --------------------------------------------------- | ------- | ----------------------------------------------------------------------- |
| Inscriptions ouvertes                               | **On**  | Turn off unless the accounts' text and the privacy policy are validated |
| Formulaires ouverts                                 | **On**  | Turn off unless the forms' privacy text is validated                    |
| Démonstration : bloc « Contact »                    | On      | No effect once a home page is published                                 |
| Réservation de places                               | On      | Academy only                                                            |
| Commandes d’entreprises ouvertes (académie)         | Off     | Academy only                                                            |
| Mesure d’audience, Adhésions ouvertes, Dons ouverts | Off     | Stay off until signed off                                               |

### In the code

The agent changes these once the text or decision is given.

| File (`apps/web/src/…`)                               | What                                                                                                                      | Who gives it         |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `modules/forms/components/public-form.tsx:160`        | « [Texte provisoire…] » under the contact and volunteer forms                                                             | PO and legal adviser |
| `modules/membership/components/join-form.tsx:93`      | Same, membership                                                                                                          | PO and legal adviser |
| `modules/membership/components/donation-form.tsx:154` | Same, donation                                                                                                            | PO and legal adviser |
| `modules/analytics/components/refusal-button.tsx:24`  | Same, audience measurement on `/confidentialite`. **Shows even while the measurement is off**                             | PO and legal adviser |
| `app/(frontend)/compte/page.tsx:45`                   | « Un compte commun aux deux sites (texte provisoire) »                                                                    | PO and legal adviser |
| `modules/content/under-construction.ts:50`            | « Le site de l’association arrive bientôt »: also the default description of every page in search engines and when shared | PO                   |
| `modules/content/under-construction.ts:55`            | `contactEmail: null`, « under construction » page only                                                                    | PO                   |
| `apps/web/public/brands/careerboost/`                 | Logo, icon and sharing image, made from a picture rather than vector files                                                | PO                   |
| `app/(frontend)/compte/adhesion/page.tsx:135`         | How a double payment is refunded                                                                                          | PO                   |
| `app/(frontend)/don/page.tsx:47`                      | « L’association ne délivre pas de reçu fiscal »                                                                           | Lawyer, accountant   |
| `modules/commerce/services/legal-settings.ts`         | « [Mention relative à la TVA à confirmer] »                                                                               | Accountant           |
| `modules/membership/donations/rules.ts:31`            | Amounts: 10, 20, 50, 100 €; from 5 to 1,000 €                                                                             | PO                   |
| `modules/forms/definitions.ts:57` and `:87`           | Volunteer choices; messages kept 12 months                                                                                | PO                   |
| `modules/analytics/definitions.ts:61`                 | Events kept 13 months                                                                                                     | PO                   |

Colours, fonts, page titles and the other wording wait for the PO's design review (M2).

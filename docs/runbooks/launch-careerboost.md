# Runbook — Launch of careerboost.upwilling.fr (Task 5.9) [HUMAN]

- Who: **[H]** the supervisor or another human admin, **[PO]** the product owner, **[A]** the agent (code, reviews, pull
  requests; never a server, an account, DNS, or an approval). Every command below is for a human.
- What: opens the association's site. The academy stays closed: `upwilling.fr` keeps its current page.
- Findings, missing texts and defaults, with their place and owner:
  [`launch-careerboost-review.md`](../progress/launch-careerboost-review.md). Below, « R3 » is a line of that file.
- **No date yet.** The site opens when every box of §1 is ticked (`docs/phase0/synthesis.md`, decision 3).

## 1. Conditions

Without all of these, the site does not open.

| ☐ | Condition | Who | Proof |
|---|---|---|---|
| ☐ | Server rented and set up | [H] | `server-setup.md`: `verify.sh` passes |
| ☐ | `upwilling.fr` on Cloudflare, zone settings applied, `admin` behind Cloudflare Access | [H] | `cloudflare-dns.md` §1 |
| ☐ | Off-site backups, and one restore done from them | [H] | `backup-restore.md` §5 and §7 |
| ☐ | A written way to restore **production** (today's tool refuses it, R4) | [A] writes, [H] tries | R4 |
| ☐ | Error tracking and uptime alerts (Task 1.6b, 1.6c) | [H] accounts, [A] code | A test alert received |
| ☐ | Email: Brevo account, domain authenticated (SPF, DKIM, DMARC) | [H] | A test message reaches Gmail and Outlook, not as spam |
| ☐ | Turnstile widget for `careerboost.upwilling.fr` and `upwilling.fr` | [H] | Keys in the production `.env` |
| ☐ | R2 bucket for images, and how the public site shows them (R2) | [H] account, [A] code | An image uploaded in the admin shows on the site |
| ☑ | Session cookie kept away from the current `upwilling.fr` site (R1): one login per site | Done | ADR-006 |
| ☐ | Legal details, privacy policy, legal notice, cookies page | [PO] and their legal adviser | No « À compléter » left (§3, step 6) |
| ☐ | Final texts, home page, logo files, design review | [PO] | Pages published |
| ☐ | Regression check on recette, with the commit to launch | [A] and [H] | `03_GIT_TESTING_PIPELINE.md` §9 |

Needed only for the feature named. Its switch stays off until then, and the site can open without it if the PO agrees:

| ☐ | Condition | Opens | Who |
|---|---|---|---|
| ☐ | The association's Stripe account, tested then live (`docs/integrations/stripe.md`) | Memberships, donations | [H] |
| ☐ | Plans, amounts, refunds, withdrawal, receipts | Memberships | [PO], lawyer, accountant |
| ☐ | Public appeal for donations, tax receipts, amounts, refunds | Donations | [PO], lawyer |
| ☐ | Audience measurement signed off (`docs/analytics/cnil-self-assessment.md`) | Page counts | [PO] |
| ☐ | Private storage for documents (ADR-029): production refuses uploads until then (R3) | Official documents | [H] account, [A] code |

## 2. Prepare, some days before (nothing is public)

1. **[A]** Freeze: only fixes are merged into `develop`. Write the CHANGELOG entry.
2. **[H]** Create `/srv/upwilling-prod/.env` from `infra/server/.env.production.example`: new secrets, never recette's.
3. **[H]** Start the edge, then the production backup container (`BACKUP_STACK=production`). The deploy agent never migrates
   production without it: set `BACKUP_CONTAINER_PRODUCTION`, and add `production` to `DEPLOY_STACKS`.
4. **[H]** Merge the promotion pull request `develop → main`, then approve the production deployment on GitHub. **[A]** never does.
5. **[H]** Wait for `deployed <commit>` in the agent's log, then, as `deploy`:

   ```bash
   docker compose -p upwilling-prod ps
   ```

   Expected: `web-upwilling`, `web-careerboost`, `cms`, `worker` and `postgres`, all `healthy`.
6. **[H]** Create the DNS records `admin` (behind Cloudflare Access) and `hooks`. **Not `careerboost` yet.** Open the admin in a
   private window: Cloudflare Access must ask who you are **before** Payload shows anything.
7. **[H]** Open `https://admin.upwilling.fr/admin` and create the first administrator **at once**: until there is one, anybody
   who passes Cloudflare Access can. The seed never runs in production.
8. **[H]** In « Réglages des sites », create one document for each site (only a super administrator can). Turn off everything that
   is not ready: see the switches in the review, part 3.
9. **[PO]** Enter the real content: legal details, contact address, menu, pages, news, documents.

## 3. See the site before everybody else

The site has no DNS record yet, and the server only answers Cloudflare. **[H]** puts Cloudflare Access on
`careerboost.upwilling.fr` (allowed: supervisor and PO), **then** creates its DNS record (Proxied). The site is then complete, at
its real address, for these people only.

| ☐ | Check | Expected |
|---|---|---|
| ☐ | 1. `https://careerboost.upwilling.fr/api/version` | The commit that was promoted |
| ☐ | 2. `https://careerboost.upwilling.fr/api/ready` | 200 |
| ☐ | 3. `/admin`, `/dev/demo` and `/api/users` on the public site | 404 |
| ☐ | 4. Home, news, documents, contact, volunteer, sign-in, on a phone and a computer | Right brand, images, no provisional text |
| ☐ | 5. Response headers of the home page (browser tools, « Network ») | `content-security-policy`, `x-frame-options`, `x-content-type-options`, `referrer-policy`, `permissions-policy`; no `x-robots-tag`, no `server` naming Caddy |
| ☐ | 6. Every page read, « À compléter », « provisoire » and « démonstration » searched | None |
| ☐ | 7. Contact and volunteer messages sent | In the admin; the notification reaches the association |
| ☐ | 8. Sign-up, confirmation email, sign-in, password reset, sign-out | Links open on `careerboost.upwilling.fr` |
| ☐ | 9. If memberships or donations open: one small real payment, its receipt by email, then its refund in Stripe | [PO] agrees to the amount first |
| ☐ | 10. A switch turned off, then on, in « Réglages des sites » | The site follows at the second visit |
| ☐ | 11. A backup from today, off-site | Present |

Any failure on 1–8 or 11 stops the launch.

## 4. Open

1. **[PO]** Written agreement to open. Not on a Friday, nor before a holiday: somebody must be there the next day.
2. **[H]** Remove Cloudflare Access from `careerboost.upwilling.fr`. **Keep it on `admin`.** This is the launch.
3. **[H]** In a private window, on mobile data: checks 1 to 5 of §3 again, and a contact message.
4. **[H]** Uptime monitor on `https://careerboost.upwilling.fr/api/ready`; test alert received.
5. **[A]** Record the version, date and known limits in the CHANGELOG and `STATUS.md`.

## 5. After

- **First hour, then day 1 and day 3 [H]:** errors, failed background jobs (admin, « Tâches de fond »), messages received,
  memory (`docker stats --no-stream`), last night's backup.
- **After one quiet week: HSTS.** Browsers then refuse plain HTTP for this site, and there is no quick way back. **[A]** opens a
  pull request adding this line to the `https://careerboost.upwilling.fr` block of `infra/server/caddy/Caddyfile` only:

  ```text
  header Strict-Transport-Security "max-age=86400"
  ```

  One more quiet week, then `max-age=31536000`. Never `includeSubDomains`, never `preload`, and not Cloudflare's HSTS setting:
  they would also cover `vlab` and the current `upwilling.fr` site.
- **Search engines [H]:** add the site to Google Search Console and give it `https://careerboost.upwilling.fr/sitemap.xml`.

## 6. Go back

Take the first line that is enough.

| Problem | What to do | Who | Effect |
|---|---|---|---|
| One feature misbehaves | Untick it in « Réglages des sites » → « Interrupteurs » | A manager | A message in its place; payments already made are kept |
| A page or text is wrong | Unpublish it, or publish an earlier version | An editor | At the second visit |
| The site must close, whatever the reason | Put Cloudflare Access back on `careerboost.upwilling.fr` | [H] | Minutes; nothing is lost, Stripe events still arrive on `hooks` |
| The new version is broken | GitHub → Actions → « Rollback » → `production` and the previous commit, then approve | [H] | The code goes back, **the database does not** |
| Data lost or damaged | Close the site (above), **do not deploy anything**, call the developer, then R4's procedure | [H] and [A] | Loses what was entered since the backup |
| Personal data exposed | Close the site, keep the logs, tell the PO **at once**: the PO and their adviser decide whether to notify the CNIL, which may be due within 72 hours | [H], [PO] | — |

A bad deployment normally undoes itself: the agent restarts the previous version when the new one does not become ready.

After any return, **[A]** writes down what happened and what will prevent it, before a second try.

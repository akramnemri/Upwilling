# ADR-006 — Accounts: Payload `users`, session cookie on `.upwilling.fr`, admin behind Cloudflare Access

- Status: Accepted; the cookie's domain changed by the update of 2026-12-28 (PO/legal decision on shared accounts across two legal entities pending)
- Date: 2026-10-18
- Source: `docs/ai/01_ARCHITECTURE.md` §3, §8

## Context

Visitors should have one account across both sites (Stratégie §8). VLAB, later, must be able to verify the
same session. The academy and the association are two legal entities.

## Decision

- Accounts live in Payload's built-in `users` collection (not tenant-scoped). Roles: `superAdmin`,
  `staff` (`editor`/`manager` per tenant), `trainer`, public account.
- Session cookie: `Domain=.upwilling.fr` in production, host-only locally, `HttpOnly`, `Secure`, `SameSite=Lax`.
  CSRF origin allowlist, login rate limiting and lockout, email verification before any payment,
  minimum password length 12.
- The admin host is protected by Cloudflare Access in addition to Payload login.
- Default until the PO decides: shared credentials and basic profile; tenant-specific data (orders,
  memberships, donations) visible only to that tenant's staff.

## Consequences

- No separate identity service to run.
- Recette must use a separate registrable domain so production cookies never reach it (ADR-017).
- Payload has no built-in second factor; Cloudflare Access covers the admin until a verified option exists.

## Revisit when

VLAB integration (needs asymmetric tokens verified locally), or the PO/legal decision on shared accounts.

## Update 2026-12-03 — Task 3.3: roles in place

- `users.roles` (account-wide, several allowed): `superAdmin`, `staff`, `trainer`; no role = public account (no
  admin access). The per-site level of staff (`editor` / `manager`) is a field on each row of the multi-tenant
  plugin's `tenants` list; a site row grants nothing without the `staff` role. A manager can do what an editor does.
- Only a super admin creates or deletes accounts and changes roles or sites (field-level access); everyone else
  reads and edits their own account only. Managers creating trainers (AC-18) is a later task.
- Access helpers live in `core/access/` (pure role functions + Payload access functions); every collection uses
  them. The admin panel admits super admins, staff and trainers. Trainers and public accounts read published
  content like a visitor (the plugin's `accessResultOverride`), nothing more.
- Accounts that existed before the migration (administrators) became super admins.

## Update 2026-12-08 — Task 3.4b: public accounts

- Public sign-up, email verification, login, logout and the account page under `/compte/…` on both sites
  (`core/accounts/`). Sign-up runs as the system (only super admins may create accounts through access control)
  and writes the email and password only. Passwords: 12 to 256 characters, for every account (collection hook).
- `verify: true`: no login before the address is confirmed (Task 3.4 decision Q2). Payload's own verification
  email is never sent; sign-up queues ours (ADR-007, ADR-012) with a link to the site, in the same transaction as
  the account. The link opens a page with a button: a GET never verifies. Payload's token does not expire; it is
  removed once used.
- Sign-up with a registered address answers like a new one and emails the owner instead (plan D2); an unverified
  account gets its link again. Accounts a super admin creates start verified, with no email (plan D3). Existing
  accounts were marked verified by the migration.
- Session cookie: `HttpOnly`, `SameSite=Lax`, `Secure` outside local, domain from `AUTH_COOKIE_DOMAIN`: unset
  locally (host-only), `.upwilling.fr` in production, the tailnet's `ts.net` domain on recette (test phase,
  ADR-025; `ts.net` is on the public suffix list). The admin shares the cookie. Logout ends the session in
  Payload, so the token stops working everywhere.
- Links in emails come from `SITE_URL_UPWILLING` / `SITE_URL_CAREERBOOST`, never from the request's Host.
- Not yet: password reset (3.4c), rate limits and Turnstile (3.4d), Payload's CSRF origin allowlist (3.4d; server
  actions already check Origin against the host).

## Update 2026-12-08 — Task 3.4c: password reset

- « Mot de passe oublié » on both sites (`/compte/mot-de-passe-oublie`, `/compte/nouveau-mot-de-passe?token=`) and
  through the admin's own page. The answer never says whether an account exists.
- Payload creates the token (valid one hour, once); its own email is never sent. A `users` hook queues ours
  (ADR-007) in the operation's transaction, for both entry points. The link goes to the site the reset was asked
  on (`SITE_URL_*`, passed in the request context by server code) or, for Payload's endpoint, to the admin's
  reset page at `ADMIN_URL` (required on a deployed cms; `https://admin.upwilling.fr` in production). Never Host.
  Admin resets are sent under the academy's name (plan D3).
- The 12–256 character rule also applies to a reset, from both entry points (Payload's reset skips
  `beforeValidate`, so a `beforeOperation` hook checks it).
- A reset unlocks the account and ends all its sessions (Payload), and confirms an unverified address: the link
  reached the mailbox (plan D1). The visitor then logs in with the new password; the session Payload opens during
  the reset is not handed out (plan D2).
- With its email disabled, Payload's per-address request interval no longer applies: limits on reset requests
  come with the other rate limits in 3.4d (plan D4).

## Update 2026-12-08 — Task 3.4d: rate limits, CSRF allowlist, lockout review

- Rate limits are fixed windows counted in PostgreSQL (`rate_limits`, plan D3): shared by every container, kept
  across restarts, no Redis. A row's key is an HMAC (Payload secret) of the rule and the subject, so the table
  holds no address or IP in clear. Counters are written outside the request transaction, so a failing operation
  still counts. The worker deletes expired rows once a day.
- Per visitor IP on the site forms (plan D2): login 10 / 10 min, sign-up 5 / h, reset request 5 / h, new password
  and email verification 10 / 10 min each. Over the limit: « Trop de tentatives. Réessayez dans quelques
  minutes. »
- Per email address, on every reset request (sites and the admin's own page, plan D5): 1 / min and 5 / h, checked
  before Payload replaces the previous link. A site visitor gets the usual answer either way; Payload's endpoint
  answers 429. Counted whether or not the account exists.
- The visitor IP is the `X-Real-IP` header our Caddy sets from `{client_ip}` (Cloudflare's `CF-Connecting-IP` in
  production, as Caddy trusts Cloudflare's ranges only), overwriting any client value. `X-Forwarded-For` is not
  read. Behind the recette Funnel every visitor shares one IP (plan D4). A missing or malformed value counts as
  one shared "unknown" visitor.
- Payload's `csrf` allowlist holds the public addresses the container knows (`SITE_URL_*`, `ADMIN_URL`; the
  `*.localhost` defaults locally). A cookie request whose Origin is elsewhere, or that has neither Origin nor a
  same-site `Sec-Fetch-Site`, is treated as logged out. Server actions keep Next's Origin-against-Host check.
- Lockout review (plan D6): unchanged at 5 failed logins per account, locked 10 minutes (Payload), with the
  per-IP limit on top. A reset unlocks the account.
- Still to come: Turnstile on sign-up (Task 3.4e, plan D1); a Cloudflare rate-limit rule once the domain exists
  (human, plan D7).

## Update 2026-12-09 — Task 3.4e: Turnstile on sign-up

- Cloudflare Turnstile guards the sign-up form on both sites (plan D1: sign-up only; login and reset keep the rate
  limits). Checked against Cloudflare's docs on 2026-12-09: script `challenges.cloudflare.com/turnstile/v0/api.js`
  (explicit rendering, loaded on the sign-up page only, never proxied); server check `POST .../turnstile/v0/siteverify`
  (form body: secret, response, remoteip, idempotency_key); tokens single use, 5 minutes, at most 2048 characters.
- Order in the sign-up action: per-IP rate limit, then Turnstile, then the account service. The server compares the
  answer's action (`sign-up`) and hostname (the site's public address) when real keys are in use; Cloudflare's test
  keys always answer for `example.com` without an action, so those two checks are skipped with them.
- A Cloudflare outage refuses the sign-up with a French message (plan D2): one retry with the same idempotency key,
  5 seconds each. Failures are logged with Cloudflare's error codes, never the token.
- Keys: `TURNSTILE_SITE_KEY` (public, sent to the page at request time, so one image serves every environment) and
  `TURNSTILE_SECRET_KEY` (secret). Unset outside production means Cloudflare's always-pass test keys: locally, in
  CI and on recette until a human creates a widget (plan D3). A production site refuses to start without real keys.
- No consent banner (plan D5): the check protects the form. Mentioning Cloudflare in the privacy notice is legal
  content, left to the supervisor and the PO. No Content-Security-Policy exists yet (plan D6); when one comes, it must
  allow `https://challenges.cloudflare.com` for scripts and frames.

## Update 2026-12-28 — one login per site until the academy opens (launch review, R1)

- Decided by the supervisor. The session cookie is **host-only** in production: `AUTH_COOKIE_DOMAIN` is no longer set
  there, nor required. With `Domain=.upwilling.fr`, browsers would also have sent every session, administrators' included,
  to the current `upwilling.fr` site and to `vlab`, which this application does not control.
- Host-only rather than one domain per container: `Domain=upwilling.fr` on the academy would still cover every subdomain.
- What changes for people: the account (address and password) stays common, but they log in on each site separately, and
  logging out of one leaves the other open. Nothing in the application relied on the shared session: both previews run on
  the admin's address.
- Going back is a setting, once every server under `upwilling.fr` is trusted with sessions. Browsers may then hold two
  cookies of the same name for a while: change `cookiePrefix`, or end all sessions, at the same time. VLAB, if it comes
  back, needs its own decision rather than this cookie.

## Update 2026-12-29 — Task 8.4: trainers' accounts

- The academy's managers create trainers' accounts, with that role only, and read them (ADR-039). Everything else about accounts still
  needs a super admin.

# Runbook — Sample content for a demonstration

- Who: the developer locally; **the supervisor** on recette. An agent never runs anything on recette.
- When: before showing both sites to the PO, or to clear them afterwards.
- What it adds: 45 items in French, published: 6 trainings, 8 sessions to come, 1 online course, 8 articles, 7 pages, 2 menus, 3
  membership plans and 10 images. The texts say that they are examples.
- What it never adds: account, password, person, order, payment, legal text, setting. It switches nothing on. **It refuses production.**

`pnpm seed` is something else: its accounts have a public password, so it stays local.

## Recette

The release that holds this command must be deployed first. The deploy agent keeps the compose files of each release in its own
volume, so the command goes through it. One line, in PowerShell or bash:

```bash
docker exec upwilling-deploy-agent-agent-1 sh -c 'D=/state/recette/releases/$(cat /state/recette/current); docker compose -p upwilling-recette --project-directory $D -f $D/compose.recette.yaml --env-file /srv/recette/.env --env-file $D/image.env run --rm -T --no-deps --entrypoint node cms /app/apps/web/dist/sample-content.mjs add --confirm-recette'
```

It takes less than a minute and ends with « 45 fait(s), 0 laissé(s). ». The worker then refreshes the pages: wait a minute, and reload twice.

A line « laissé » says why: already added, a person's content at the same address (a home page or a menu, for example), or
something a person deleted, which is not brought back.

To remove it, the same command with `remove` instead of `add`. It keeps, and names:

- what a person changed, even as a draft (the whole course as soon as one lesson was changed);
- what is used elsewhere: a session with reservations, a course with learners, an image shown on somebody's page.

Session dates and article dates are worked out from the day it runs. For a later demonstration: `remove`, then `add`.

## Before the demonstration

Switches, in « Réglages des sites » → « Interrupteurs », one document per site. Only what you want to show:

| Site | Switch | What it opens |
| --- | --- | --- |
| Career Boost | Adhésions ouvertes | `/adhesion`, with the three example plans |
| Career Boost | Dons ouverts | `/don` |
| Academy | Commandes d’entreprises ouvertes | Orders on the sessions of the two trainings with an example price |
| Academy | Paiement … par virement | The same orders, by bank transfer (bank details first, in « Réglages de vente ») |
| Academy | Cours en ligne ouverts aux apprenants | The course, once a manager gives an account access to it (« Accès aux cours ») |

The forms and the reservation of seats are on by default. Paying needs the test keys of Stripe on the stack. Turn the switches off
afterwards.

Still visible, because only the PO can fill it in: « [À compléter] » in the footers and legal pages, the VAT note next to prices, the
academy's logo. `/documents` is empty.

## Locally

From `apps/web`, with `.env.local` and a migrated database:

```bash
pnpm sample-content add
pnpm sample-content remove
```

With `pnpm seed` before it, the two « À propos » pages of the seed stay. Pages already visited stay in the cache unless the worker runs: stop the
site, delete `apps/web/.next/dev/cache/fetch-cache`, start it again.

## How it works

`apps/web/src/sample-content`: texts (`academy.ts`, `career-boost.ts`, `course.ts`), images drawn by code (`images.ts`), and
`loader.ts`. Each item is created in one transaction with a line in Payload's key-value table (`sample-content:<key>`): the documents and
when they last changed. That is how a second run and `remove` know what is ours. Never change the key of an item.

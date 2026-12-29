# Module `analytics` — server events and page counters (Tasks 5.8a, 5.8b)

Counts what our own server does and which pages are read, without personal data ([ADR-028](../decisions/ADR-028-analytics-own-counters.md)).
Code: `apps/web/src/modules/analytics`. Plan: [plan-5.8.md](../analytics/plan-5.8.md).

## Server events

### What is recorded

| Event | When |
|---|---|
| `volunteer_application_received` | A volunteer application is stored (a duplicate does not count) |
| `contact_message_received` | A contact message is stored (same) |
| `membership_checkout_started` | A new membership and its order are saved, before Stripe's page (Task 5.8c) |
| `membership_activated` | A membership's payment gives it, once, in the same transaction (same) |
| `donation_checkout_started` | Stripe's page for a donation is opened (Task 5.6) |
| `donation_received` | A donation's payment is recorded, once, in the same transaction (Task 5.6) |

The steps of a company's order (`order_*`, Task 7.5) are in [purchase-funnel.md](purchase-funnel.md).

In-company requests are not counted yet: their event name is only reserved in [events.md](../analytics/events.md).

One row in `analytics_events` holds the site, the event name, the **day in Paris** (stored as noon UTC, never the real
time) and the allowed properties: `kind` for donations, the training, session, seats and reduction for orders, the course and how far for the online courses. No identifier, not even hashed.

### Rules

- **Off by default.** Nothing is recorded until the site's « Mesure d'audience » switch (« Réglages du site » →
  « Interrupteurs ») is turned on. Missing or unreadable settings count as off. In production it stays off until the PO signs
  the [self-assessment](../analytics/cnil-self-assessment.md).
- **Append-only.** Only the application writes, as the system. Nobody creates, changes or deletes an event through the
  admin or the API. Managers read their own site, super admins both; editors, trainers, accounts and visitors nothing.
- **`screenOnly` events are in no list and no API answer**, for anybody: the online courses' events, about too few people. Only
  their screen reads them, added up (`countKeptEvents`).
- **Never costs the change it counts.** The event is written in the caller's transaction, inside a savepoint: if it
  fails, a warning is logged (`analytics.record`) and the message is still saved.
- **13 months.** The worker deletes older events once a day (provisional; every period is in [retention.md](../analytics/retention.md)).

### Adding an event

1. Add its line to [events.md](../analytics/events.md) first, with the question it answers.
2. Add it to `ANALYTICS_EVENTS` with its French label and allowed property values, then create the migration (the
   name is a database enum).
3. Call `recordEvent(req, tenant, event)` from `modules/analytics/server`, with the `req` of the transaction that makes the
   change, and await it. If working out its properties needs the database, pass a function instead: a failure in it is then
   forgotten too. Unknown properties are refused by the types and removed at run time.

## Page counters

**The figures are indicative.** Anyone can send views to the site, and robots that hide are counted: read trends, not exact
audiences.

### What is stored

Two tables that Payload does not know, so no admin list and no API can show them. Each row is one number:

| Table | One number per |
|---|---|
| `analytics_page_views` | site, day in Paris, page |
| `analytics_referrers` | site, day in Paris, domain the visitor came from |

They are kept apart on purpose: nobody can tell which page a visitor from a given site opened. A trainer's page counts as
`/formateurs/[slug]`. There is no row per visit, no time and no visitor.

### How a view is counted

1. When the switch is on, the page sends its address to `POST /mesure` once it is loaded, and again at each navigation
   inside the site. With the first page it also sends the host name the visitor came from. It sends no cookie, and an error
   is ignored.
2. The server always answers 204, counted or not. It counts only if all of this holds:
   - `Origin` is the site's own address, and the user agent is not an obvious robot;
   - the page exists on that site: the sitemap's addresses, the legal templates and the news list (`app/public-paths.ts`).
     So `/documents` counts but not each file, `/adhesion` only while « Adhésions ouvertes » is on, `/don` only while « Dons ouverts » is, and `/don/merci` never. Never `/compte`, `/admin` or `/dev`;
   - the site has had fewer than 300 views this minute, all visitors together;
   - « Mesure d'audience » is on, read from the database: off means off at once. Unreadable means off.
3. A referrer is kept only if it is a public host name other than the site's own: no IP address, port, credentials or path.
   Past 200 different ones in a day, new ones count as `other`.

The IP address and cookies are not used. The user agent is read in memory only. A failure logs its kind (`analytics.pageView`),
never the page, the referrer or the visitor. The servers' general request log is a separate subject.

**Why not a limit per visitor?** It would need the IP address. The rate limits of the forms keep a keyed hash of it, which can
stay about a day. The limit per site is held in the container's memory instead. A flood can use it up, and real views of that
minute are then lost.

### Report

« Mesure d’audience » in the admin menu (`/admin/mesure-audience`): views per page and per referrer domain, for one site and
one month (this one and the twelve before). Super admins see both sites, managers their own; everyone else gets a 404.

Exact numbers never leave the server, and a small one cannot be worked out:

- numbers are rounded to the nearest ten after adding up the month, and « moins de 10 » replaces the smaller ones;
- the total adds up the rounded numbers shown, without the small lines, and says so;
- equal lines are in alphabetical order; pages and referrers are never crossed.

Each table shows 100 lines at most and says how many it leaves out.

### Refusing

`/confidentialite` has a button to refuse, and to accept again, whether the switch is on or off. The refusal is the only thing
written in the browser (local storage, `mesure-audience`), for that site and that browser. If the browser blocks its storage,
nothing is sent. The texts are placeholders: the PO and their legal adviser write the final ones.

### Deletion

The worker deletes numbers older than 13 months once a day, as for the events.

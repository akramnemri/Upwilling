# Phase 0 — Synthesis and decisions to take

- Task 4.3, written 2026-12-28 for the decision session. Sources: the five Essai reports, the ADRs, and _Phase 0 —
  Analyse et décision_ (internal document, not in this repository).
- **The PO has not decided anything here.** The PO is unavailable, so every recommendation is a **provisional default**
  chosen by the team: reversible, and preferably free, simple and professional.
- Legal, tax and accounting points are working assumptions, **to be confirmed** by an accountant or a lawyer. The
  questions for them are in [`po-legal-brief.md`](po-legal-brief.md).
- Every number comes from a report. Effort figures are the reports' judgements, not measurements.

## In short

1. **No Essai asks us to change the architecture.** One application can serve both sites, and it can carry the LMS and
   the payments.
2. **The academy is the large part.** The minimal LMS and payments for companies are estimated at **36–51
   developer-days** together, before the rest of the catalogue and session booking.
3. **The open points are mostly not technical:** VAT status, payment by individuals, Stripe accounts, a production server,
   the domain, texts and brand files.
4. **One finding changes the product:** as we read the Labour Code, a person paying for their own training cannot pay
   in full at the order (to confirm with a lawyer). This conflicts with "buy online, immediate access" (AC-03).

## Results of the Essais

| Essai | Result | Main proof | Still open |
|---|---|---|---|
| [1 — Deployment chain](essai-1.md) | **Conclusive** for its criterion | Three merges in a row reached recette with no manual step; a backup was really restored | No real server; no production stack has ever run |
| [2 — Design system](essai-2.md) | **Conclusive** on the technical side | One shared value changes both brands; Career Boost's blue changes Career Boost only; visual tests catch both | PO design review |
| 3 — VLAB | **Postponed** | None: VLAB is out of scope ([ADR-015](../decisions/ADR-015-vlab-out-of-scope.md)) | Nothing to do in this project phase |
| [4 — Two sites, one application](essai-4.md) | **Conclusive** | No content crosses from one site to the other, for every role and operation tested | PO confirmation; legal answer on shared accounts |
| [5 — Minimal LMS](essai-5.md) | **Conclusive** | Draft, review, publication, protected lesson and progress all work on Payload | Timed test by a non-developer; a real lesson; files on R2 |
| [6 — Payments and invoicing](essai-6.md) | **Conclusive for our side only** | Repeated, simultaneous or disordered payment events give one paid order and one place per participant | Real Stripe; an accountant's review of the invoice |

Essai 6's success criterion is an invoice that an accounting service would accept as it stands. No accountant has seen
the sample yet, so **that criterion is not met so far**.

## What is measured, not tested, and assumed

| Measured or tested | Not tested | Assumed |
|---|---|---|
| Merge to recette in 5 min 47 s (one deploy timed) | Production deployment on a real server | The planned 8 GB server is enough |
| 436 MiB for everything on the test server, idle, on 2026-11-06, **before Payload was installed** | Memory with Payload in use; any load; many learners at once | Effort estimates of Essais 5 and 6 |
| Backup restored into recette on 2026-11-01 | Off-site backup | Training is VAT-exempt and outside e-invoicing |
| 44 of 187 screenshots per brand changed for a shared value; 101 against 0 for Career Boost's blue | The PO's opinion of the design | Colors, fonts and texts are acceptable |
| 71 isolation, account and switch tests passed (Essai 4) | — | Two legal entities may share one login |
| 31 payment tests passed (Essai 6), with events we signed ourselves | Real Stripe pages, events, 3-D Secure, refunds | Stripe behaves as documented |

No report could compare its time with the source document's caps: an AI agent did the work and nobody measured
developer-days. **Do not use the Essais' duration to plan the next milestones.**

## Decision grid (Phase 0, §5)

The rows are those of the source document, translated.

| If… | Then… | Our answer today |
|---|---|---|
| Multi-site validated + propagation validated + simple VLAB integration | Monorepo, one Next.js + Payload application for both sites, VLAB beside it: the recommended scenario, confirmed | **Applies for the two sites.** The first two conditions are met. The VLAB condition was not tested (Essai 3 postponed), so that part is neither confirmed nor rejected. |
| Multi-site not conclusive (Essai 4) | Two Next.js applications in the monorepo, sharing design system and authentication | **Does not apply.** Essai 4 is conclusive. Stays the fallback. |
| LMS too expensive to build (Essai 5) | Reduce the launch to selling sessions and simple access to content; postpone quizzes and certificates | **For the PO.** It is feasible: 20–28 developer-days for the minimal version. Whether that is too expensive depends on a budget we do not have. By default we already postpone quizzes and certificates. |
| Sales dominated by live sessions (Q2) | Minimal LMS; effort goes to the catalogue, quotes and invoicing | **Q2 is not answered.** The default (minimal LMS) fits this case and "both equally". |
| VLAB to be embedded at clients' sites (Q1) | LTI compliance of VLAB as a separate project, outside the sites | **Q1 is not answered.** No effect on the two sites: VLAB is out of scope. |
| Content to be kept outside the site (Q3) | Course content as Markdown in Git, published by Next.js; Payload keeps catalogue and sales | **Does not apply.** [ADR-009](../decisions/ADR-009-content-source-of-truth.md) keeps content in Payload with Markdown import and export. Essai 5 tested both for text, lists, code and blocks; not images or tables. |
| Deployment chain not conclusive (Essai 1) | Review the hosting before any development | **Does not apply.** The chain works. The production server still has to be rented. |

## Decisions to take

"Blocks" means what cannot be finished, or go live, without the answer. Development continues on the defaults.

### 1. Architecture

- **Recommendation:** confirm one application for both sites ([ADR-002](../decisions/ADR-002-single-multitenant-app.md)),
  with shared accounts limited to login and basic profile
  ([ADR-006](../decisions/ADR-006-accounts-sessions.md)).
- **Reason:** Essai 4 met its criterion with the official plugin; one admin and one codebase to maintain. A second
  application would solve no problem we met.
- **Who decides:** the PO for the architecture; the PO with a lawyer for accounts shared by two legal entities.
- **Blocks:** opening public accounts for real. Separating accounts later would be a significant change, so this legal
  answer is wanted early.

### 2. LMS scope at launch

- **Recommendation:** the minimal LMS: courses, modules, lessons, enrollment with access duration, progress, private
  files, trainer review workflow, Markdown import and export, one pilot course. **Quizzes, certificates, reviews, trainer
  space and statistics come after launch.**
- **Reason:** 20–28 developer-days for the minimal version, 17–25 more for the enriched one (Essai 5). No separate LMS
  is needed. If this is still too much, launch the academy with sessions and requests first, and the LMS after.
- **Who decides:** the PO, who also answers Q2 (e-learning or live sessions?) and names the first course to sell.
- **Blocks:** the final scope of M8 and M10, and the academy's launch content (M9).

### 3. Launch dates

- **Recommendation:** no date yet. Launch **Career Boost first, then the academy**, each when its conditions are met,
  and set a date only when the human actions below have an owner.
- **Reason:** no report supports a date: capacity was not measured, and the main obstacles are outside the code. A date
  given today would be invented.
- **Who decides:** the PO (dates, texts); the supervisor (technical readiness).
- **Blocks:** the go-live tasks 5.9 and 9.5, and the plan for writing the texts.

| Condition | Career Boost (M5) | Academy (M9) |
|---|---|---|
| Rented server, domain on Cloudflare, off-site backups, alerts | Needed | Needed |
| Legal details, privacy notice, final texts, logos, design review | Needed | Needed, plus training declaration number, terms of sale and training contract |
| Real Stripe account, tested | The association's, for memberships and donations | The company's |
| Accountant's answers | Donation tax receipts | VAT status, invoice wording, invoicing tool |
| Lawyer's answers | Shared accounts | Shared accounts; payment by individuals |

Career Boost could open without online membership or donations if its Stripe account is late. That would change M5's
exit criteria, so it is the PO's choice.

### 4. Invoicing tool

- **Recommendation:** buy nothing now. Build against a simulated tool, ask the accountant which tool they use, and take
  that one. Without an answer: **Pennylane Essentiel, 24 € HT a month** (Essai 6).
- **Reason:** a dedicated tool takes care of numbering, credit notes and e-invoicing, and staff can use it without us.
  This is the one place where we do not recommend the free or cheapest route: Dolibarr (free) is one more server
  application to maintain, and our own invoices would make tax rules our responsibility. Abby Plus is cheaper (180 €
  HT a year), but nobody has checked that it suits the academy's legal form.
- **Who decides:** the PO, with the accountant.
- **Blocks:** Task 7.4 and the first real sale. **More urgent, and independent of the site:** if the company is
  VAT-registered, it should already be able to _receive_ e-invoices, since 1 September 2026 according to Essai 6 (to
  confirm with the accountant).

**Linked decision: payment by individuals.** Default: no online payment by individuals at launch. They send a
request; companies pay by card, transfer or purchase order. Reason: the Labour Code articles quoted in Essai 6 (10
days to withdraw, then 30 % at most). Opening it costs 5–8 more developer-days. The lawyer confirms, the PO decides.
It blocks AC-03 for individuals.

### 5. Data plan

- **Recommendation:** count page views ourselves, without any visitor data
  ([ADR-028](../decisions/ADR-028-analytics-own-counters.md)), plus events recorded by our server without personal data.
  Keep the analytics database and the Metabase dashboards for M9. _Updated 2026-12-28: this first said Umami, which the
  supervisor dropped after the study for Task 5.8._
- **Reason:** nothing more to run, and the events must be in the code before launch or the first months are lost. The
  source document suggested Matomo, which stays the option to study if visitor statistics are wanted. That our counters
  need no consent banner is **our own assessment, to be validated**, not a confirmed fact.
- **Who decides:** the PO chooses the questions the data must answer and how long it is kept. A data analyst writes the
  list and builds the dashboards; the PO must name that person.
- **Blocks:** Task 5.8, then 7.5 and M9. The source document wanted this plan before development started, so it is
  already late.

### 6. Task split between developers

- **Recommendation:** keep the split of the source documents. **Developer A:** content, pages, LMS, design-system
  components. **Developer B:** payments, invoicing, infrastructure, deployment. Each reviews the other's work,
  always for the design system. The two meet at one function: a paid order asks the LMS to give access.
- **Reason:** it matches the modules, and M7 (16–23 developer-days, companies only) and M8 (20–28) are of similar size.
  Parallel branches that each change the database must still be merged one at a time.
- **Who decides:** the supervisor, with the PO for the time available. **To confirm first:** how many developers there
  really are and how many days a week; the reports only describe an AI agent supervised by one person.
- **Blocks:** any calendar for M7 and M8. It does not block current work.

### Summary

| # | Decision | Provisional default | Decides |
|---|---|---|---|
| 1 | Architecture | One application, shared login | PO (+ lawyer) |
| 2 | LMS at launch | Minimal; quizzes and certificates later | PO |
| 3 | Launch dates | Career Boost, then academy; conditions, no date yet | PO + supervisor |
| 4 | Invoicing tool | The accountant's tool, otherwise Pennylane Essentiel | PO + accountant |
| 4b | Individuals paying online | Not at launch; request form | PO + lawyer |
| 5 | Data plan | Own page counters and server events; dashboards in M9 | PO + data analyst |
| 6 | Developer split | A: content and LMS; B: payments and infrastructure | Supervisor + PO |

VLAB is not on this list: ADR-015 already keeps it out of this project.

## Differences between documents

| Point | What the documents say | What we use |
|---|---|---|
| Buying e-learning online (AC-03) | Requirements and roadmap: online purchase, immediate access. Essai 6: not for individuals as it stands. | Companies only at launch, until a lawyer answers |
| How individuals pay | Essai 6's text proposes a payment link after the withdrawal period; its decisions table and the legal brief say no online payment at launch. | No online payment at launch; the link is the later version |
| Withdrawal period | Essai 6: 10 days in the Code, 14 online from secondary sources. | 14, the longer one, to confirm |
| "Conclusive" for Essai 6 | True for our code; the source criterion needs an accountant. | Criterion open |
| Start of M5 and later | Phase 0 and the roadmap: nothing before the decision session. Supervisor, 2026-12-28: work may start on reversible defaults. | The supervisor's instruction, with more rework if the PO decides otherwise |
| Academy effort | The internal strategy document has one estimate for the whole academy phase. Essais 5 and 6 exceed it with the LMS and payments alone. | The Essais' figures; the PO should know before setting dates |

## Proposed changes to the roadmap (not applied)

For the supervisor's approval. `05_ROADMAP.md` is unchanged.

- **Overview:** record that the supervisor lifted, for now, the rule "no M5+ before the decision session".
- **M5:** add a task before 5.5 for the shared payment core and the Stripe simulator (ADR-011 update). Write the event
  list before 5.8. Add off-site backups, error tracking, uptime alerts and a memory check with Payload to 5.9.
- **M6:** individuals reserve or ask through a request, without payment; companies follow the order path (6.2, 6.3).
- **M7:** companies only by default. 7.4 connects a dedicated tool through a replaceable interface. Add tasks for
  refunds and disputes, and for tests on real Stripe. Move payment by individuals to an optional task.
- **M8:** add Essai 5's corrections: clear review buttons, dated comment thread, "do not publish" on a lesson, a limited
  view of names for managers (a personal-data decision), a browser test for each role, the server hook that keeps
  trainers on drafts, and a decision on tables and images in lessons.
- **M9:** state the launch conditions above; measure load with Payload, booking and checkout on the real server.
- **M10:** use Essai 5's estimate (17–25 developer-days) and split it into tasks after launch.

## After the session

Write the answers in the table at the end of [`po-legal-brief.md`](po-legal-brief.md) and in ADRs, then update the
roadmap. Until then, no default in this document counts as approved.

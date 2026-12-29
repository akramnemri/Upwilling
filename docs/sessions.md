# Public sessions, seats and waitlist (`catalog` module)

Task 6.2 (AC-05, AC-06), 2026-12-28. Code: `apps/web/src/modules/catalog` (`services/seats.ts` decides who gets a
seat). Academy only: sessions appear on `/formations/<slug>`, a person's reservations on `/compte/reservations`.

**Delays, fields and texts are PROVISIONAL**: the PO was unavailable, so each is a reversible default.

## How it works

- A session (`public-sessions`) belongs to one training, has a start, an end, a place and a number of seats, and is a
  draft, open or cancelled. Dates are typed and shown on Paris time, and stored in UTC.
- Reserving needs a verified account. A free seat is held for payment; without one, the person joins the waitlist.
- When a seat is freed (cancellation, delay over, seats added), it is offered to the first person waiting.
- Cancelling a session is final: every reservation is released and every participant gets an email.

| State | Meaning | Next |
|---|---|---|
| `held` | Seat kept, waiting for payment: 24 h | `confirmed`, `released`, `expired` |
| `waitlisted` | No seat yet | `offered`, `released` |
| `offered` | Seat freed for somebody who waited: 48 h to pay | `confirmed`, `released`, `expired` |
| `confirmed` | Paid (today: company orders only, Task 7.1) | `released` |
| `released` | Given up, or session cancelled | |
| `expired` | Not paid in time | |

No delay runs past the start of the session, and reservations close when it starts.

## Why it cannot overbook

Every operation locks the session's row first (`SELECT … FOR UPDATE`) and does all its work in that transaction, so
operations on one session run one after the other, from any container. The database adds its own guard: a unique index
allows one active reservation per person and session.

The worker frees overdue seats every minute. Correctness does not depend on it: reserving and cancelling settle the
session first. With the worker stopped, only the offers and the emails wait.

## Company orders (Task 7.1)

A seat ordered by a company has a `companyOrder` and no participant. It follows the same states, lock and deadline, and all the
seats of an order move together (`docs/modules/company-orders.md`).

## For M7: individuals

Call `confirmReservation(req, reservationId)` inside the payment's transaction. It is safe to call twice. The answer
`expired` means the money arrived too late and the seat may belong to somebody else: refund, or offer another session.
Cancelling a paid seat (with its refund) does not exist yet.

## Personal data

- Stored: which account, which session, which state and when. No name, phone or address is copied.
- Purpose: hold the seat, contact the participant about it.
- Who reads it: the person, and the academy's managers and super admins (with the email address read from the account).
  Editors, trainers and the association's staff do not.
- Jobs and logs hold the reservation's number only. The email address is read when the email is sent.
- Deleting an account empties the link to it; the reservation stays, anonymous. A held seat then expires as usual.
- Retention: **not decided**, nothing is deleted automatically (question 5). A step that forgets, after 12 months, who never had the seat
  is ready and switched off ([retention.md](analytics/retention.md)).

## Switch and settings

« Réservation de places en session » (site settings, Interrupteurs) stops new reservations at once; cancelling still
works. The worker container needs `SITE_URL_UPWILLING` for the links in its emails.

## Questions for the PO

1. Are 24 h to pay, and 48 h for a seat freed from the waitlist, right?
2. Until when can people reserve? Today, until the session starts.
3. May a training « Sur devis » have public sessions? Today nothing prevents it.
4. Should staff be able to add, cancel or confirm a reservation by hand (phone, bank transfer)? Today they only read, except the transfers of the companies
   (`docs/modules/company-orders.md`).
5. How long are reservations kept after a session?
6. Are the texts of the five emails and of the « Paiement » notice right?
7. Should participants be told when a session's dates or place change? Today they are not.

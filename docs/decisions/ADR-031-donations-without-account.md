# ADR-031 — Donating without an account

- Status: Accepted (decided by the supervisor on 2026-12-28; the PO may reverse it)
- Date: 2026-12-28
- Source: roadmap Task 5.6 (CB-04). Amends `docs/ai/01_ARCHITECTURE.md` §8 for donations only

## Context

The architecture asks for a verified email address « before any purchase, membership or donation ». A one-time donor needs
nothing from an account: no access, no renewal, no history. Asking for one means a password, a verification email and more
personal data than the donation needs.

## Decision

1. **A one-time donation asks for a name, an email address and an amount. No account, and no verified address.** Memberships
   and every purchase keep the rule of the architecture.
2. **We send nothing before a payment.** Otherwise the form would let anybody make us write to somebody else.
3. **What an account would have limited is limited otherwise:** Cloudflare Turnstile, 5 payment pages an hour per IP address, 60
   for the whole site, a minimum of 5 €, and a page that lives 35 minutes instead of 24 hours.
4. **In production, no payment opens while the association's name, address or registration number is missing**, the rule
   memberships follow (ADR-030): somebody without an account must at least know whom they paid.
5. **The donor's name and email are on the order only**, and are erased after 30 days when nothing was paid.

## Alternatives

- **An account, as for memberships:** rejected, for the reasons above.
- **A link by email to confirm the address first:** one more step before giving, and it lets anybody send our email to others.

## Consequences

- A mistyped address is not noticed: the receipt goes to the wrong person or to nobody. A manager can download it.
- The receipt is sent as an attachment only: no public link, and no page where a donor could find it again.
- `/compte` shows no donation, even to somebody who has an account with the same address: the address is not proven.
- Access and erasure requests go through the email address (`exportOrders`, `anonymizeOrders`), whose owner must be checked
  by hand.
- These limits slow down people testing stolen cards; they do not stop them. Cards are typed on Stripe's page, where one page
  may receive several attempts that only Stripe sees. **When the real account opens, check Radar's settings and alerts (human).**
- The limit of the whole site can be used to close donations until the hour ends. It is the lesser harm, and it is logged.

## Revisit when

Monthly donations are built (a donor must be able to cancel), or the PO or their legal adviser asks to identify donors.

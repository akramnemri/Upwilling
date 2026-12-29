/**
 * Membership of the association (Task 5.5; CB-02, CB-03): states and rules. No Payload or Next.js import: collections,
 * services, pages and tests share it. The delays are PROVISIONAL (docs/modules/membership.md).
 */
import type { TenantSlug } from "../core";

/** The only site with members: every other one answers 404. */
export const MEMBERSHIP_SITE: TenantSlug = "careerboost";
export const JOIN_PATH = "/adhesion";
export const OWN_MEMBERSHIP_PATH = "/compte/adhesion";
/** The PDF of one's own receipt. */
export const receiptPath = (id: number): string => `${OWN_MEMBERSHIP_PATH}/recu/${id}`;
/** Starts the reference of the orders that pay a membership. */
export const MEMBERSHIP_REFERENCE_PREFIX = "adhesion-";
/** Set on the addresses Stripe sends the person back to. It only chooses a text: it proves nothing. */
export const PAYMENT_PARAM = "paiement";

export const MEMBERSHIP_STATUSES = ["pending_payment", "active", "expired", "cancelled"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const MEMBERSHIP_STATUS_LABELS: Readonly<Record<MembershipStatus, string>> = {
  pending_payment: "En attente de paiement",
  active: "Active",
  expired: "Terminée",
  cancelled: "Annulée",
};

/**
 * 02_CODING_STANDARDS.md §14. `cancelled` can still become `active`: a payment may arrive after the person changed
 * their mind or the payment page expired, and money received always counts (`placeFor`).
 */
const TRANSITIONS: Readonly<Record<MembershipStatus, readonly MembershipStatus[]>> = {
  pending_payment: ["active", "cancelled"],
  active: ["expired"],
  expired: [],
  cancelled: ["active"],
};

export function canMove(from: MembershipStatus, to: MembershipStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const RENEWAL_WINDOW_DAYS = 30;

/** A member may renew during the last days of their membership, not before. */
export function canRenew(endsAt: Date, now: Date): boolean {
  return endsAt.getTime() - now.getTime() <= RENEWAL_WINDOW_DAYS * DAY_MS;
}

/** A payment page lives 24 hours at Stripe: older than that, a pending membership is replaced, never paid again. */
export const PAYMENT_PAGE_MS = DAY_MS;

type ActivePeriod = { readonly id: number; readonly endsAt: Date };

/**
 * The active membership that ends last: the only one a renewal may follow. There can be several, a renewal being active
 * before it starts. Joining and `placeFor` must agree on it, or a payment we allowed would be « à rembourser ».
 */
export function lastToEnd(active: readonly ActivePeriod[]): ActivePeriod | undefined {
  return active.toSorted((a, b) => b.endsAt.getTime() - a.endsAt.getTime())[0];
}

/**
 * What a payment gives, knowing the person's memberships that are active when it is recorded. `refund`: they already
 * have what this payment was for, so it neither activates nor extends anything.
 */
export function placeFor(
  paid: { renewalOf: number | null },
  active: readonly ActivePeriod[],
  paidAt: Date,
): { kind: "activate"; startsAt: Date } | { kind: "refund" } {
  const latest = lastToEnd(active);
  if (latest === undefined) {
    // A renewal paid after the end of what it renews starts at the payment, like a first membership.
    return { kind: "activate", startsAt: paidAt };
  }
  return latest.id === paid.renewalOf
    ? { kind: "activate", startsAt: latest.endsAt }
    : { kind: "refund" };
}

/** « 30 € » or « 12,50 € » */
export function formatEuros(cents: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

/** « 12 mois » */
export const formatDuration = (months: number): string => `${months} mois`;

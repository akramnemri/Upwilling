/**
 * One-time donations to the association (Task 5.6, CB-04): states and rules. No Payload or Next.js import, except types:
 * the form, the action, the collection and the tests share it. The checks are apart (validation.ts): the form would carry
 * their library to the browser. Amounts and delays are PROVISIONAL (docs/modules/donations.md).
 */
import { RETENTION_DAYS } from "../../core/retention";

export const DONATE_PATH = "/don";
/** Where Stripe sends the donor back. Nothing in the address, on purpose: the page thanks and proves nothing. */
export const DONATION_THANKS_PATH = "/don/merci";

export const DONATION_STATUSES = ["pending_payment", "received", "cancelled"] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

export const DONATION_STATUS_LABELS: Readonly<Record<DonationStatus, string>> = {
  pending_payment: "En attente de paiement",
  received: "Reçu",
  cancelled: "Abandonné",
};

/** Money received always counts: a late payment moves `cancelled` to `received`. Nothing leaves `received`. */
const TRANSITIONS: Readonly<Record<DonationStatus, readonly DonationStatus[]>> = {
  pending_payment: ["received", "cancelled"],
  received: [],
  cancelled: ["received"],
};

export function canMoveDonation(from: DonationStatus, to: DonationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Whole euros. */
export const SUGGESTED_AMOUNTS = [10, 20, 50, 100] as const;
export const MIN_DONATION = 5;
export const MAX_DONATION = 1_000;
/** The choice that goes with the free amount. */
export const OTHER_AMOUNT = "other";

/** Every donation order starts with this, and no other order does. */
export const DONATION_REFERENCE_PREFIX = "don-";
/**
 * Life of the payment page, counted from the order. Stripe accepts 30 minutes at least, counted when it opens the page:
 * the rest is a margin. Short, so that fewer pages lie open to people testing stolen cards.
 */
export const PAYMENT_PAGE_MINUTES = 35;
/** Name and email of somebody who never paid are erased after this. */
export const UNPAID_DONOR_RETENTION_DAYS = RETENTION_DAYS.unpaidDonors;

export type DonationField = "amount" | "otherAmount" | "name" | "email";
export type DonationErrors = Partial<Record<DonationField, string>>;
/** What the visitor sent, as typed. */
export type DonationValues = Record<DonationField, string>;
export type DonationInput = { amountCents: number; name: string; email: string };

/**
 * One-time donations to the association (Task 5.6, CB-04): states and rules. No Payload or Next.js import, except types:
 * the form, the action, the collection and the tests share it. Amounts and delays are PROVISIONAL (docs/modules/donations.md).
 */
import { z } from "zod";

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
export const UNPAID_DONOR_RETENTION_DAYS = 30;

export type DonationField = "amount" | "otherAmount" | "name" | "email";
export type DonationErrors = Partial<Record<DonationField, string>>;
/** What the visitor sent, as typed. */
export type DonationValues = Record<DonationField, string>;
export type DonationInput = { amountCents: number; name: string; email: string };

const euros = (amount: number): string => amount.toLocaleString("fr-FR");

const FREE_AMOUNT_MESSAGE = `Indiquez un montant en euros entiers, de ${euros(MIN_DONATION)} à ${euros(MAX_DONATION)} €, sans virgule.`;

/**
 * The amount in cents, or what to correct. Digits only: `12,5`, `-5`, `1e3`, `1 000` and `０` are refused rather than
 * guessed. A suggested amount and a free one together are refused too: we would not know which one the person meant.
 */
function parseAmount({
  amount,
  otherAmount,
}: Pick<DonationValues, "amount" | "otherAmount">): { cents: number } | { errors: DonationErrors } {
  const free = otherAmount.trim();
  if (amount !== "" && amount !== OTHER_AMOUNT) {
    const suggested = SUGGESTED_AMOUNTS.find((value) => String(value) === amount);
    if (suggested === undefined) {
      return { errors: { amount: "Choisissez un des montants proposés." } };
    }
    if (free !== "") {
      return {
        errors: {
          amount: `Vous avez choisi ${suggested} € et saisi un autre montant : gardez un seul des deux.`,
        },
      };
    }
    return { cents: suggested * 100 };
  }
  if (free === "") {
    return amount === OTHER_AMOUNT
      ? { errors: { otherAmount: FREE_AMOUNT_MESSAGE } }
      : { errors: { amount: "Choisissez un montant." } };
  }
  const value = /^[1-9]\d{0,3}$/.test(free) ? Number(free) : Number.NaN;
  return value >= MIN_DONATION && value <= MAX_DONATION
    ? { cents: value * 100 }
    : { errors: { otherAmount: FREE_AMOUNT_MESSAGE } };
}

const MAX_NAME = 100;
const MAX_EMAIL = 254;

const donorSchema = z.object({
  name: z
    .string()
    // Control characters have no place in a name, and PostgreSQL refuses the null character.
    .transform((value) => value.replace(/\p{Cc}+/gu, " ").trim())
    .pipe(
      z.string().min(1, "Indiquez votre nom.").max(MAX_NAME, `${MAX_NAME} caractères au maximum.`),
    ),
  email: z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .pipe(
      z
        .email("Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.")
        .max(MAX_EMAIL, `${MAX_EMAIL} caractères au maximum.`),
    ),
});

/** The only check that counts: the browser's own are a convenience. */
export function parseDonation(
  values: DonationValues,
): { ok: true; data: DonationInput } | { ok: false; errors: DonationErrors } {
  const amount = parseAmount(values);
  const donor = donorSchema.safeParse(values);
  if (donor.success && "cents" in amount) {
    return { ok: true, data: { ...donor.data, amountCents: amount.cents } };
  }
  const errors: DonationErrors = "errors" in amount ? { ...amount.errors } : {};
  for (const { path, message } of donor.error?.issues ?? []) {
    const field = path[0];
    if (field === "name" || field === "email") {
      errors[field] ??= message;
    }
  }
  return { ok: false, errors };
}

import { z } from "zod";

import {
  type DonationErrors,
  type DonationInput,
  type DonationValues,
  MAX_DONATION,
  MIN_DONATION,
  OTHER_AMOUNT,
  SUGGESTED_AMOUNTS,
} from "./rules";

/** What a donor sent, checked on the server (Task 5.6). Never imported by the form: see rules.ts. */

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

/**
 * Price of a training (Task 6.1): an amount in integer cents of euro, excluding tax, or « sur devis ». Exactly
 * one of the two applies. The VAT wording is a PO input: until it is given, the site shows `VAT_NOTE`.
 */
export type TrainingPrice =
  { readonly kind: "onQuote" } | { readonly kind: "fixed"; readonly exclTaxCents: number };

/** Visible placeholder, never an invented VAT statement (01_ARCHITECTURE.md §17, question 3). */
export const VAT_NOTE = "[À confirmer par le PO] Mention relative à la TVA";

/** 100 000 €: far above any real training, low enough to catch extra zeros. */
const MAX_PRICE_CENTS = 10_000_000;

/** The rule of the « Prix » field: an amount or « sur devis », never both, never neither. */
export function validatePrice(exclTaxCents: unknown, onQuote: unknown): true | string {
  const hasAmount = exclTaxCents !== null && exclTaxCents !== undefined;
  if (onQuote === true) {
    return hasAmount
      ? "Un prix ou « Sur devis », pas les deux : videz le prix ou décochez « Sur devis »."
      : true;
  }
  if (!hasAmount) {
    return "Indiquez un prix, ou cochez « Sur devis ».";
  }
  return isPriceInCents(exclTaxCents)
    ? true
    : "Nombre entier de centimes, entre 1 et 10 000 000 (par exemple 120000 pour 1 200 €).";
}

function isPriceInCents(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) <= MAX_PRICE_CENTS;
}

/** The price of a stored training. A published one always passes `validatePrice`. */
export function toTrainingPrice(stored: {
  onQuote?: boolean | null;
  priceExclTaxCents?: number | null;
}): TrainingPrice {
  // Anything unexpected reads « sur devis »: never show an amount that may be wrong.
  return stored.onQuote !== true && isPriceInCents(stored.priceExclTaxCents)
    ? { kind: "fixed", exclTaxCents: stored.priceExclTaxCents }
    : { kind: "onQuote" };
}

/** « 1 200 € HT », « 99,50 € HT » or « Sur devis ». */
export function formatPrice(price: TrainingPrice): string {
  if (price.kind === "onQuote") {
    return "Sur devis";
  }
  return `${formatEuros(price.exclTaxCents)} HT`;
}

/** « 1 200 € » or « 99,50 € » */
export function formatEuros(cents: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

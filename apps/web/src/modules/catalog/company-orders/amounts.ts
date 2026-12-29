import type { LegalSettings } from "../../commerce/server";
import type { TrainingPrice } from "../price";

/**
 * PROVISIONAL — the only place where a company's price, its reductions (Task 7.2, ADR-036) and its VAT wording are decided
 * (Task 7.1), until the accountant has answered questions 2 and 3 of docs/phase0/po-legal-brief.md.
 *
 * A reduction is taken off the price of one person, in whole cents, and the total is that price times the seats: what the page
 * shows, what the order keeps and what Stripe charges cannot differ by a cent. The form runs this too, to show the total of the
 * seats being typed; the server runs it again and refuses another price.
 */

/** Beyond this it is a typing mistake, or a gift: neither is sold online. */
export const MAX_REDUCTION_PERCENT = 90;
/** Stripe charges nothing below 0,50 €. A reduction that would lead there does not apply. */
export const MIN_REDUCED_PRICE_CENTS = 50;

export type ReductionValue = { readonly percent: number } | { readonly amountCents: number };

export const REDUCTION_KINDS = ["code", "member", "group"] as const;
export type ReductionKind = (typeof REDUCTION_KINDS)[number];

/** The reduction an order got, kept with it. */
export type AppliedReduction = {
  readonly kind: ReductionKind;
  readonly label: string;
  /** Taken off the price of each person. */
  readonly unitCents: number;
};

export type GroupRate = { readonly minSeats: number; readonly percent: number };

/** Everything the price depends on, except the number of seats. Sent to the form: nothing secret in it. */
export type CompanyPricing = {
  /** Before any reduction. */
  readonly listUnitPriceCents: number;
  /** Shown next to every amount, and kept with the order. */
  readonly vatNote: string;
  readonly groupRates: readonly GroupRate[];
  /** What members of the association are offered. Null: nothing. */
  readonly memberPercent: number | null;
  /** The buyer asked for it, and is a member. */
  readonly isMember: boolean;
  /** The code the buyer typed, once accepted. */
  readonly code: {
    readonly code: string;
    readonly label: string;
    readonly value: ReductionValue;
  } | null;
};

export type CompanyPrice = {
  /** What is paid for each person. */
  readonly unitPriceCents: number;
  readonly totalCents: number;
  readonly reduction: AppliedReduction | null;
};

/** The VAT wording of a price or an invoice, marked while nobody has validated it. */
export const vatNoteOf = ({
  confirmed,
  vatMention,
}: Pick<LegalSettings, "confirmed" | "vatMention">): string =>
  confirmed ? vatMention : `[Mention provisoire] ${vatMention}`;

/**
 * What is charged for one seat without reduction, or `null` when these seats cannot be sold online: a price « sur devis », or a
 * legal entity that charges VAT. Adding the tax means rounding rules and invoices that nobody has validated, and leaving it out
 * would undercharge.
 */
export function listPrice(
  price: TrainingPrice,
  settings: LegalSettings,
): Pick<CompanyPricing, "listUnitPriceCents" | "vatNote"> | null {
  if (price.kind === "onQuote" || settings.vatRegime === "standard") {
    return null;
  }
  return {
    listUnitPriceCents: price.exclTaxCents,
    vatNote: vatNoteOf(settings),
  };
}

/**
 * What a reduction takes off this price; half a cent goes to the customer. `null`: too little would be left to pay. Whole numbers
 * all the way: `price * percent` stays far below what a number holds exactly.
 */
export function reductionOf(value: ReductionValue, unitPriceCents: number): number | null {
  const cents =
    "percent" in value
      ? Math.floor((unitPriceCents * value.percent + 50) / 100)
      : value.amountCents;
  return cents > 0 && unitPriceCents - cents >= MIN_REDUCED_PRICE_CENTS ? cents : null;
}

/** The only price of these seats: the best reduction applies, alone. Never two added together. */
export function companyPrice(pricing: CompanyPricing, seats: number): CompanyPrice {
  const { listUnitPriceCents, groupRates, memberPercent, isMember, code } = pricing;
  const offers: { kind: ReductionKind; label: string; value: ReductionValue }[] = [
    ...groupRates
      .filter(({ minSeats }) => seats >= minSeats)
      .map(({ minSeats, percent }) => ({
        kind: "group" as const,
        label: `Tarif groupe, dès ${String(minSeats)} personnes`,
        value: { percent },
      })),
    ...(isMember && memberPercent !== null
      ? [
          {
            kind: "member" as const,
            label: "Tarif membre Career Boost",
            value: { percent: memberPercent },
          },
        ]
      : []),
    // Last: at the same amount, the buyer keeps their code for another time.
    ...(code === null ? [] : [{ kind: "code" as const, label: code.label, value: code.value }]),
  ];
  let reduction: AppliedReduction | null = null;
  for (const { kind, label, value } of offers) {
    const unitCents = reductionOf(value, listUnitPriceCents);
    if (unitCents !== null && unitCents > (reduction?.unitCents ?? 0)) {
      reduction = { kind, label, unitCents };
    }
  }
  const unitPriceCents = listUnitPriceCents - (reduction?.unitCents ?? 0);
  return { unitPriceCents, totalCents: unitPriceCents * seats, reduction };
}

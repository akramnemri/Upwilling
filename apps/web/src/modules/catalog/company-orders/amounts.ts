import type { LegalSettings } from "../../commerce/server";
import type { TrainingPrice } from "../price";

/**
 * PROVISIONAL — the only place where a company's price and its VAT wording are decided (Task 7.1), until the accountant has
 * answered questions 2 and 3 of docs/phase0/po-legal-brief.md. Both come from « Réglages de vente ».
 */
export type CompanyPrice = {
  unitPriceCents: number;
  totalCents: number;
  /** Shown next to every amount, and kept with the order. */
  vatNote: string;
};

/**
 * What a company pays, or `null` when these seats cannot be sold online: a price « sur devis », or a legal entity that charges
 * VAT. Adding the tax means rounding rules and invoices that nobody has validated, and leaving it out would undercharge.
 */
export function companyPrice(
  price: TrainingPrice,
  seats: number,
  { confirmed, vatRegime, vatMention }: LegalSettings,
): CompanyPrice | null {
  if (price.kind === "onQuote" || vatRegime === "standard") {
    return null;
  }
  return {
    unitPriceCents: price.exclTaxCents,
    totalCents: price.exclTaxCents * seats,
    vatNote: confirmed ? vatMention : `[Mention provisoire] ${vatMention}`,
  };
}

/**
 * What a membership receipt says (Task 5.5 PR B, ADR-030). These facts are saved with the receipt when it is issued:
 * nothing here is read again later. No Payload or Next.js import.
 */
import { formatDuration, formatEuros } from "../definitions";
import { formatDay, formatLastDay } from "../membership-dates";

export type ReceiptFacts = {
  number: string;
  issuedAt: Date;
  /** The association: name, legal form, address, registration. A missing detail is a visible placeholder. */
  issuer: readonly string[];
  payerName: string;
  planName: string;
  durationMonths: number;
  startsAt: Date;
  endsAt: Date;
  amountCents: number;
  paidAt: Date;
  orderReference: string;
};

/** As printed: only text, so the saved copy and the PDF cannot differ. */
export type ReceiptContent = {
  title: string;
  issuer: readonly string[];
  rows: readonly { label: string; value: string }[];
  notes: readonly string[];
};

/** Copy to be validated by the PO. It must stay plain that this is not a tax receipt (CB-02, CB-04). */
export function receiptContent(facts: ReceiptFacts): ReceiptContent {
  return {
    title: `Reçu de paiement n° ${facts.number}`,
    issuer: facts.issuer,
    rows: [
      { label: "Émis le", value: formatDay(facts.issuedAt) },
      { label: "Reçu de", value: facts.payerName },
      {
        label: "Objet",
        value: `Adhésion « ${facts.planName} », ${formatDuration(facts.durationMonths)}`,
      },
      {
        label: "Période",
        value: `Du ${formatDay(facts.startsAt)} au ${formatLastDay(facts.endsAt)} inclus`,
      },
      { label: "Montant payé", value: formatEuros(facts.amountCents) },
      { label: "Payé le", value: formatDay(facts.paidAt) },
      { label: "Moyen de paiement", value: "Paiement en ligne" },
      { label: "Référence", value: facts.orderReference },
    ],
    notes: ["Ce document est un reçu de paiement. Ce n’est pas un reçu fiscal."],
  };
}

const PARIS_YEAR = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric" });

/** Numbers restart each year, in Paris (provisional, PO). */
export const receiptYear = (issuedAt: Date): number => Number(PARIS_YEAR.format(issuedAt));

/** « CB-2026-0001 » */
export const receiptNumber = (year: number, sequence: number): string =>
  `CB-${year}-${String(sequence).padStart(4, "0")}`;

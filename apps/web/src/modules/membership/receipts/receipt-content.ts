/**
 * What a receipt says (Task 5.5 PR B, ADR-030). These facts are saved with the receipt when it is issued: nothing here is
 * read again later. No Payload or Next.js import.
 */
import { formatDuration, formatEuros } from "../definitions";
import { formatDay, formatLastDay } from "../membership-dates";

/** What a receipt can be for. Donations (Task 5.6) will be another kind, in the same numbers. */
export const RECEIPT_KINDS = ["membership"] as const;
export type ReceiptKind = (typeof RECEIPT_KINDS)[number];
export const RECEIPT_KIND_LABELS: Readonly<Record<ReceiptKind, string>> = {
  membership: "Adhésion",
};

export type ReceiptLine = { label: string; value: string };

export type ReceiptFacts = {
  number: string;
  issuedAt: Date;
  /** The association: name, legal form, address, registration. A missing detail is a visible placeholder. */
  issuer: readonly string[];
  payerName: string;
  /** What was paid for: the only part that depends on the kind. */
  subject: readonly ReceiptLine[];
  amountCents: number;
  paidAt: Date;
  orderReference: string;
};

/** As printed: only text, so the saved copy and the PDF cannot differ. */
export type ReceiptContent = {
  title: string;
  issuer: readonly string[];
  rows: readonly ReceiptLine[];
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
      ...facts.subject,
      { label: "Montant payé", value: formatEuros(facts.amountCents) },
      { label: "Payé le", value: formatDay(facts.paidAt) },
      { label: "Moyen de paiement", value: "Paiement en ligne" },
      { label: "Référence", value: facts.orderReference },
    ],
    notes: ["Ce document est un reçu de paiement. Ce n’est pas un reçu fiscal."],
  };
}

export function membershipSubject(membership: {
  planName: string;
  durationMonths: number;
  startsAt: Date;
  endsAt: Date;
}): ReceiptLine[] {
  return [
    {
      label: "Objet",
      value: `Adhésion « ${membership.planName} », ${formatDuration(membership.durationMonths)}`,
    },
    {
      label: "Période",
      value: `Du ${formatDay(membership.startsAt)} au ${formatLastDay(membership.endsAt)} inclus`,
    },
  ];
}

const PARIS_YEAR = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric" });

/** Numbers restart each year, in Paris (provisional, PO). */
export const receiptYear = (issuedAt: Date): number => Number(PARIS_YEAR.format(issuedAt));

/** « CB-2026-0001 » */
export const receiptNumber = (year: number, sequence: number): string =>
  `CB-${year}-${String(sequence).padStart(4, "0")}`;

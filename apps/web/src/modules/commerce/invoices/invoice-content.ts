import { formatIban, type BankDetails } from "../bank-details";

/**
 * What an invoice or a credit note says (Task 7.4, ADR-037). These facts are saved with the document when it is issued:
 * nothing here is read again later. No Payload or Next.js import.
 */
import { pdfAmount } from "../../../lib/pdf/pdf-text";
import { withFirstOfMonth } from "../../../lib/french-date";

export const INVOICE_KINDS = ["invoice", "credit_note"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];
export const INVOICE_KIND_LABELS: Readonly<Record<InvoiceKind, string>> = {
  invoice: "Facture",
  credit_note: "Avoir",
};

/** A calendar date in France, YYYY-MM-DD: an invoice has a day, not an hour. */
export type Day = string;

export type InvoiceLine = {
  readonly label: string;
  readonly quantity: number;
  /** Negative for a reduction. */
  readonly unitPriceCents: number;
};

/** Money already received, or money expected (Task 7.3: transfer, purchase order). */
export type Settlement =
  | { readonly status: "paid"; readonly paidOn: Day; readonly means: string }
  | { readonly status: "due"; readonly dueOn: Day };

export type InvoiceFacts = {
  /** Name, legal form, address, registrations: one per line. A missing detail is a visible placeholder. */
  readonly seller: readonly string[];
  readonly buyer: { readonly name: string; readonly address: string; readonly siren: string };
  readonly lines: readonly InvoiceLine[];
  /** Why no VAT is charged. Taxed sales do not exist yet: nobody has validated their rounding. */
  readonly vatMention: string;
  readonly settlement: Settlement;
  readonly orderReference: string;
  /** The buyer's own number (Task 7.3). */
  readonly purchaseOrderNumber?: string;
  /** Where to send the money, on an invoice to pay by transfer. */
  readonly bank?: BankDetails;
};

/** The invoice a credit note cancels, and why. */
export type Correction = {
  readonly number: string;
  readonly issuedOn: Day;
  readonly reason: string;
  /** Nothing was received for the invoice: nothing to give back. */
  readonly unpaid?: boolean;
};

/** Everything a document is drawn from, saved as it is. */
export type InvoiceContent = InvoiceFacts & {
  readonly kind: InvoiceKind;
  readonly number: string;
  readonly issuedOn: Day;
  readonly specimen: boolean;
  /** Credit notes only. */
  readonly corrects: Correction | null;
};

export const totalOf = (lines: readonly InvoiceLine[]): number =>
  lines.reduce((sum, { quantity, unitPriceCents }) => sum + quantity * unitPriceCents, 0);

export const SPECIMEN = "SPÉCIMEN — sans valeur";

/**
 * One unbroken series per legal entity, for invoices and credit notes together, never restarted (provisional, question 7 of
 * docs/phase0/po-legal-brief.md). Specimens have a series of their own: they can never take a real number.
 */
export const invoiceNumber = (sequence: number, specimen: boolean): string =>
  `${specimen ? "SPECIMEN" : "UW"}-${String(sequence).padStart(6, "0")}`;

export const invoiceFilename = (kind: InvoiceKind, number: string): string =>
  `${kind === "invoice" ? "facture" : "avoir"}-${number}.pdf`;

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const parisDay = (moment: Date): Day => PARIS_DAY.format(moment);
/** Noon, as the admin's date fields do: the same day in France and in UTC. */
export const dayToDate = (day: Day): Date => new Date(`${day}T12:00:00.000Z`);

const FRENCH_DAY = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", dateStyle: "long" });
/** « 28 janvier 2027 » */
export const formatDay = (day: Day): string => withFirstOfMonth(FRENCH_DAY.format(dayToDate(day)));

const EUROS = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
/** « 1 350,00 € »: always with cents on an invoice. */
export const formatAmount = (cents: number): string => pdfAmount(EUROS.format(cents / 100));

type Fact = { readonly label: string; readonly value: string };

/** As printed: only text. */
export type InvoiceText = {
  readonly title: string;
  readonly specimen: string | null;
  readonly seller: readonly string[];
  readonly buyer: readonly string[];
  readonly facts: readonly Fact[];
  readonly rows: readonly (readonly [
    label: string,
    quantity: string,
    unit: string,
    amount: string,
  ])[];
  readonly totals: readonly Fact[];
  readonly notes: readonly string[];
};

function settlementFact(settlement: Settlement): Fact {
  return settlement.status === "paid"
    ? { label: "Paiement", value: `Reçu le ${formatDay(settlement.paidOn)}, ${settlement.means}` }
    : { label: "À payer au plus tard le", value: formatDay(settlement.dueOn) };
}

/**
 * French copy and mandatory mentions, PROVISIONAL: the accountant has not validated them (docs/phase0/essai-6.md, sources 1, 2
 * and 7).
 */
export function invoiceText(content: InvoiceContent): InvoiceText {
  const { kind, number, buyer, lines, settlement, corrects } = content;
  const total = totalOf(lines);
  const facts: Fact[] = [{ label: "Émis le", value: formatDay(content.issuedOn) }];
  if (corrects === null) {
    facts.push(settlementFact(settlement));
    if (settlement.status === "due" && content.bank !== undefined) {
      const { holder, iban, bic } = content.bank;
      facts.push(
        { label: "Paiement", value: "par virement bancaire" },
        { label: "Titulaire du compte", value: holder },
        { label: "IBAN", value: formatIban(iban) },
        { label: "BIC", value: bic },
        { label: "Référence à indiquer", value: number },
      );
    }
  } else {
    facts.push(
      {
        label: "Annule",
        value: `la facture n° ${corrects.number} du ${formatDay(corrects.issuedOn)}, en totalité`,
      },
      { label: "Motif", value: corrects.reason },
    );
  }
  if (content.purchaseOrderNumber !== undefined) {
    facts.push({ label: "Votre bon de commande", value: content.purchaseOrderNumber });
  }
  facts.push({ label: "Commande", value: content.orderReference });

  const balance: Fact =
    corrects !== null && corrects.unpaid !== true
      ? { label: "À vous rembourser", value: formatAmount(total) }
      : {
          label: "Reste à payer",
          value: formatAmount(corrects !== null || settlement.status === "paid" ? 0 : total),
        };
  return {
    title: `${INVOICE_KIND_LABELS[kind]} n° ${number}`,
    specimen: content.specimen ? SPECIMEN : null,
    seller: content.seller,
    buyer: [buyer.name, ...buyer.address.split("\n"), `SIREN ${buyer.siren}`],
    facts,
    rows: lines.map(({ label, quantity, unitPriceCents }) => [
      label,
      String(quantity),
      formatAmount(unitPriceCents),
      formatAmount(quantity * unitPriceCents),
    ]),
    totals: [
      { label: "Total HT", value: formatAmount(total) },
      { label: "TVA", value: formatAmount(0) },
      { label: "Total TTC", value: formatAmount(total) },
      balance,
    ],
    notes: [
      `${content.vatMention}.`,
      "Nature de l’opération : prestation de services.",
      ...(corrects === null
        ? [
            "Pas d’escompte pour paiement anticipé.",
            "En cas de retard de paiement : pénalités au taux de la Banque centrale européenne majoré de 10 points, exigibles sans rappel, et indemnité forfaitaire de 40 € pour frais de recouvrement.",
          ]
        : []),
    ],
  };
}

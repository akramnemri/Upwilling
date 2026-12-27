import type { Order } from "../../../payload-types";
import type { Seller } from "./sellers";

/** Everything printed on an invoice, frozen when it is issued. Amounts are integer cents. */
export type InvoiceDocument = {
  number: string;
  issuedOn: string;
  dueOn: string;
  serviceLabel: string;
  seller: Seller;
  buyer: { name: string; address: string; siren: string | null; vatNumber: string | null };
  purchaseOrderNumber: string | null;
  line: { label: string; participants: string[]; quantity: number; unitPriceCents: number };
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  paid: boolean;
  /** Legal wording, in the order it is printed. */
  mentions: string[];
};

/** Adds days to a calendar date (YYYY-MM-DD), without any time zone. */
export function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

/** Terms used when the order does not set its own. To confirm with the accountant. */
const DEFAULT_TERMS_DAYS = 30;

export function buildInvoiceDocument(
  order: Order,
  seller: Seller,
  numbering: { number: string; issuedOn: string },
): InvoiceDocument {
  const paid = order.status === "paid";
  const dueOn = paid
    ? numbering.issuedOn
    : addDays(numbering.issuedOn, order.paymentTermsDays ?? DEFAULT_TERMS_DAYS);
  const isBusiness = Boolean(order.customerSiren);
  return {
    ...numbering,
    dueOn,
    serviceLabel: order.sessionLabel,
    seller,
    buyer: {
      name: order.customerName,
      address: order.customerAddress,
      siren: order.customerSiren ?? null,
      vatNumber: order.customerVatNumber ?? null,
    },
    purchaseOrderNumber: order.purchaseOrderNumber ?? null,
    line: {
      label: order.sessionLabel,
      participants: order.participants.map(({ name }) => name),
      quantity: order.participants.length,
      unitPriceCents: order.unitPriceCents,
    },
    // Training is assumed exempt (to confirm with the accountant): the price is both net and total.
    subtotalCents: order.totalCents,
    vatCents: 0,
    totalCents: order.totalCents,
    paid,
    mentions: [
      "Nature de l'opération : prestation de services.",
      `${seller.vatMention}.`,
      "Escompte pour paiement anticipé : néant.",
      // Between businesses only.
      ...(isBusiness
        ? [
            "Pénalités de retard : taux de refinancement de la BCE majoré de 10 points, exigibles sans rappel dès le lendemain de l'échéance.",
            "Indemnité forfaitaire pour frais de recouvrement en cas de retard : 40 €.",
          ]
        : []),
      ...(seller.trainingDeclaration === undefined ? [] : [seller.trainingDeclaration]),
    ],
  };
}

import type { TenantSlug } from "../../core";

/**
 * What the application asks from an invoicing tool, whichever it is (ADR-011 update, D3). No implementation yet: the
 * simulated one comes with Task 7.4, the real tool (provisional default: Pennylane) once the accountant has answered.
 * Every operation is repeatable: called again with the same reference, it returns the first result.
 */
export interface InvoicingTool {
  issueInvoice(request: InvoiceRequest): Promise<IssuedInvoice>;
  /** Cancels all or part of an invoice. An issued invoice is never edited or deleted. */
  issueCreditNote(request: {
    tenant: TenantSlug;
    reference: string;
    invoiceNumber: string;
    amountCents: number;
  }): Promise<IssuedInvoice>;
  markPaid(payment: { tenant: TenantSlug; invoiceNumber: string; paidOn: string }): Promise<void>;
  getPdf(document: { tenant: TenantSlug; number: string }): Promise<Uint8Array>;
}

export type InvoiceRequest = {
  tenant: TenantSlug;
  /** The order's reference. */
  reference: string;
  customer: {
    name: string;
    email: string;
    address: string;
    /** Companies only. */
    siren?: string;
    vatNumber?: string;
    purchaseOrderNumber?: string;
  };
  lines: { label: string; quantity: number; unitPriceCents: number }[];
  currency: string;
  vatMention: string;
  /** Calendar date, YYYY-MM-DD. */
  dueOn: string;
};

export type IssuedInvoice = { number: string; issuedOn: string; totalCents: number };

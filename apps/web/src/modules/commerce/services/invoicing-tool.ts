import type { PayloadRequest } from "payload";

import type { TenantSlug } from "../../core";
import type { Correction, Day, InvoiceFacts } from "../invoices/invoice-content";

/**
 * What the application asks from an invoicing tool, whichever it is (ADR-011 update, D3; ADR-037). Today the site makes the
 * documents itself (site-invoicing-tool.ts); the real tool (provisional default: Pennylane) replaces it in `invoicingToolFor`
 * once the accountant has answered. The tool gives the number and the file; our register (invoices.ts) keeps a copy of both,
 * and is all the rest of the application knows.
 *
 * Every operation is repeatable: our transaction may fail after the tool has answered, and the job then asks again. Called with
 * the same `reference`, a tool gives back its first document. One whose file is not ready yet throws: the job tries again later.
 */
export interface InvoicingTool {
  issueInvoice(req: PayloadRequest, request: InvoiceRequest): Promise<IssuedDocument>;
  /** Cancels a whole invoice. An issued invoice is never edited or deleted. */
  issueCreditNote(req: PayloadRequest, request: CreditNoteRequest): Promise<IssuedDocument>;
  /** For invoices issued before their payment (Task 7.3). Those paid online say so when they are issued. */
  markPaid(
    req: PayloadRequest,
    payment: { site: InvoicingSite; number: string; paidOn: Day },
  ): Promise<void>;
}

export type InvoicingSite = { tenant: TenantSlug; tenantId: number };

export type InvoiceRequest = {
  site: InvoicingSite;
  /** Unique per document. */
  reference: string;
  facts: InvoiceFacts;
};

/** `facts` are those of the invoice, as they were. */
export type CreditNoteRequest = InvoiceRequest & { corrects: Correction };

export type IssuedDocument = {
  number: string;
  issuedOn: Day;
  /** Made for a test: worth nothing, and it says so. */
  specimen: boolean;
  /** Place in our own series; null when the numbers are the tool's. */
  sequence: number | null;
  pdf: Buffer;
};

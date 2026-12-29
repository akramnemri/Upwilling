import type { PayloadRequest } from "payload";

/** Jobs of the invoices (Task 7.4). Their input is a number: no name, address or content is stored with a job. */
export const COMPANY_INVOICE_TASK = "companyInvoice";
export const COMPANY_INVOICE_EMAIL_TASK = "companyInvoiceEmail";

// In the caller's transaction: queued only if what they follow is saved.

export async function queueCompanyInvoice(
  req: PayloadRequest,
  companyOrderId: number,
): Promise<void> {
  await req.payload.jobs.queue({ task: COMPANY_INVOICE_TASK, input: { companyOrderId }, req });
}

export async function queueCompanyInvoiceEmail(
  req: PayloadRequest,
  invoiceId: number,
): Promise<void> {
  await req.payload.jobs.queue({ task: COMPANY_INVOICE_EMAIL_TASK, input: { invoiceId }, req });
}

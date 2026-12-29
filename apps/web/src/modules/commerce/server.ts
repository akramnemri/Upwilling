// Server entry of the `commerce` module (see core/server.ts).
export { handleStripeWebhook } from "./server/stripe-webhook";
export {
  closePaymentPage,
  findOpenPaymentPage,
  openPaymentPage,
  type ClosedPage,
} from "./services/checkout";
export { anonymizeOrders, eraseUnpaidCustomers, exportOrders } from "./services/data-requests";
export {
  parisDay,
  INVOICE_KIND_LABELS,
  type InvoiceFacts,
  type InvoiceKind,
} from "./invoices/invoice-content";
export {
  emailInvoice,
  exportInvoices,
  findInvoicesOfOrder,
  issueCreditNote,
  issueInvoice,
  serveInvoice,
  type InvoiceLink,
} from "./services/invoices";
export type { InvoicingTool, IssuedDocument } from "./services/invoicing-tool";
export { findLegalSettings, type LegalSettings } from "./services/legal-settings";
export {
  findOrder,
  lockOrder,
  placeOrder,
  type CommerceSite,
  type NewOrder,
} from "./services/orders";
export { stripeFor, webhookSecretFor } from "./services/stripe-client";
export type { OrderStatusHandler } from "./jobs/process-stripe-event";
export { inTransaction, transactionSql } from "./services/transaction";

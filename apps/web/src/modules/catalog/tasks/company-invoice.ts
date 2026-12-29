import type { Payload, TaskConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { parisDay } from "../../commerce";
import { emailInvoice } from "../../commerce/server";
import { siteUrl } from "../../core/payload";
import { sendSiteEmail } from "../../notifications";
import { COMPANY_ORDERS_PATH, companyOrderHref } from "../company-orders/definitions";
import { CATALOG_SITE } from "../definitions";
import { settleCompanyInvoice } from "../services/company-invoices";
import { companyInvoiceEmail } from "./company-invoice-email";
import { COMPANY_INVOICE_EMAIL_TASK, COMPANY_INVOICE_TASK } from "./queue-company-invoice";

/** Worker: the invoice, its payment or the credit note that the state of an order calls for (ADR-037, ADR-042). */
export const companyInvoiceTask: TaskConfig<"companyInvoice"> = {
  slug: COMPANY_INVOICE_TASK,
  label: "Émettre une facture ou un avoir",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [{ name: "companyOrderId", type: "number", required: true }],
  outputSchema: [{ name: "issued", type: "checkbox", required: true }],
  handler: async ({ input, req }) => ({
    output: { issued: (await settleCompanyInvoice(req.payload, input.companyOrderId)) !== null },
  }),
};

const sendCompanyInvoice = (payload: Payload, invoiceId: number): Promise<boolean> =>
  emailInvoice(payload, invoiceId, async (req, invoice) => {
    const { docs } = await payload.find({
      collection: "company-orders",
      where: { orderReference: { equals: invoice.orderReference } },
      select: { status: true, dueOn: true, heldUntil: true },
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
    });
    const order = docs[0];
    await sendSiteEmail(payload, {
      req,
      site: CATALOG_SITE,
      to: invoice.to,
      content: (siteName) =>
        companyInvoiceEmail({
          siteName,
          kind: invoice.kind,
          number: invoice.number,
          specimen: invoice.specimen,
          orderReference: invoice.orderReference,
          paid: invoice.paid,
          transfer:
            order?.status === "pending_payment" && order.dueOn && order.heldUntil
              ? {
                  dueOn: parisDay(new Date(order.dueOn)),
                  heldUntil: parisDay(new Date(order.heldUntil)),
                }
              : null,
          url: `${siteUrl(CATALOG_SITE, getEnv())}${order === undefined ? COMPANY_ORDERS_PATH : companyOrderHref(order.id)}`,
        }),
      attachments: [invoice.attachment],
    });
  });

/** Worker: emails an invoice or a credit note to the buyer. Retried like `sendEmail`. Runs as the system. */
export const companyInvoiceEmailTask: TaskConfig<"companyInvoiceEmail"> = {
  slug: COMPANY_INVOICE_EMAIL_TASK,
  label: "Envoyer une facture ou un avoir par e-mail",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [{ name: "invoiceId", type: "number", required: true }],
  outputSchema: [{ name: "sent", type: "checkbox", required: true }],
  handler: async ({ input, req }) => ({
    output: { sent: await sendCompanyInvoice(req.payload, input.invoiceId) },
  }),
};

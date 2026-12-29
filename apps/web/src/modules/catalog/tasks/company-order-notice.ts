import type { TaskConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { findOrder } from "../../commerce/server";
import { siteUrl } from "../../core/payload";
import { sendSiteEmail } from "../../notifications";
import { companyOrderHref, type CompanyOrderStatus } from "../company-orders/definitions";
import { CATALOG_SITE } from "../definitions";
import { companyOrderEmail } from "./company-order-emails";
import {
  COMPANY_ORDER_MESSAGES,
  COMPANY_ORDER_NOTICE_TASK,
  type CompanyOrderMessage,
} from "./queue-seat-notification";

/** The state each message is about. If the order has moved on before the email left, the email is dropped. */
const ABOUT: Readonly<Record<CompanyOrderMessage, CompanyOrderStatus>> = {
  confirmed: "confirmed",
  seatsLost: "to_refund",
  sessionCancelled: "cancelled",
  sessionCancelledToRefund: "to_refund",
};

/**
 * Tells the buyer what became of their order (Task 7.1), at the address they paid with. Participants get nothing from here. Worker
 * only, retried like `sendEmail`. Runs as the system: the only input is the number of an order our own service queued.
 */
export const companyOrderNoticeTask: TaskConfig<"companyOrderNotice"> = {
  slug: COMPANY_ORDER_NOTICE_TASK,
  label: "Prévenir une entreprise de sa commande",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [
    { name: "companyOrderId", type: "number", required: true },
    {
      name: "message",
      type: "select",
      required: true,
      options: COMPANY_ORDER_MESSAGES.map((value) => ({ value, label: value })),
    },
  ],
  outputSchema: [{ name: "sent", type: "checkbox", required: true }],
  handler: async ({ input, req }) => {
    const found = await req.payload.findByID({
      collection: "company-orders",
      id: input.companyOrderId,
      // The session.
      depth: 1,
      disableErrors: true,
      overrideAccess: true,
      req,
    });
    const tenant = found?.tenant;
    if (
      found?.status !== ABOUT[input.message] ||
      typeof found.session !== "object" ||
      typeof tenant !== "object" ||
      tenant === null
    ) {
      return { output: { sent: false } };
    }
    const order = await findOrder(req.payload, tenant.id, found.orderReference);
    if (!order?.customerEmail) {
      // Erased: nobody to tell.
      return { output: { sent: false } };
    }
    const { startsAt, endsAt, location } = found.session;
    await sendSiteEmail(req.payload, {
      site: CATALOG_SITE,
      to: order.customerEmail,
      content: (siteName) =>
        companyOrderEmail(input.message, {
          siteName,
          training: found.trainingTitle,
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          location,
          seats: found.seats,
          totalCents: found.totalCents,
          vatNote: found.vatNote,
          orderReference: found.orderReference,
          url: `${siteUrl(CATALOG_SITE, getEnv())}${companyOrderHref(found.id)}`,
        }),
    });
    return { output: { sent: true } };
  },
};

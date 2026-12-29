import type { PayloadRequest, TaskConfig } from "payload";

import { getEnv } from "../../../lib/env";
import { getLogger } from "../../../lib/logger";
import { parisDay } from "../../commerce";
import { findOrder } from "../../commerce/server";
import { siteUrl } from "../../core/payload";
import { sendSiteEmail } from "../../notifications";
import { companyOrderHref, type CompanyOrderStatus } from "../company-orders/definitions";
import { CATALOG_SITE } from "../definitions";
import { companyOrderEmail, transferToCheckEmail } from "./company-order-emails";
import {
  COMPANY_ORDER_MESSAGES,
  COMPANY_ORDER_NOTICE_TASK,
  type CompanyOrderMessage,
} from "./queue-seat-notification";

async function findContactEmail(req: PayloadRequest, tenantId: number): Promise<string | null> {
  const { docs } = await req.payload.find({
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    select: { contactEmail: true },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  return docs[0]?.contactEmail || null;
}

/** The state each message is about. If the order has moved on before the email left, the email is dropped. */
const ABOUT: Readonly<Record<CompanyOrderMessage, CompanyOrderStatus>> = {
  confirmed: "confirmed",
  seatsLost: "to_refund",
  sessionCancelled: "cancelled",
  sessionCancelledToRefund: "to_refund",
  transferDueSoon: "pending_payment",
  transferLate: "pending_payment",
  transferToCheck: "pending_payment",
};

/**
 * Tells the buyer what became of their order (Task 7.1), at the address they ordered with, or the academy that a transfer is
 * late. Participants get nothing from here. Worker only, retried like `sendEmail`. Runs as the system: the only input is the
 * number of an order our own service queued.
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
    const { message } = input;
    const transfer =
      found.dueOn && found.heldUntil
        ? {
            dueOn: parisDay(new Date(found.dueOn)),
            heldUntil: parisDay(new Date(found.heldUntil)),
          }
        : null;
    if (message === "transferToCheck") {
      const to = await findContactEmail(req, tenant.id);
      if (to === null || transfer === null) {
        getLogger().warn(
          { operation: "catalog.companyOrderNotice", companyOrderId: found.id },
          "late transfer: the academy has no contact address to tell",
        );
        return { output: { sent: false } };
      }
      await sendSiteEmail(req.payload, {
        site: CATALOG_SITE,
        to,
        content: (siteName) =>
          transferToCheckEmail({
            siteName,
            companyOrderId: found.id,
            totalCents: found.totalCents,
            heldUntil: transfer.heldUntil,
          }),
      });
      return { output: { sent: true } };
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
        companyOrderEmail(message, {
          siteName,
          training: found.trainingTitle,
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          location,
          seats: found.seats,
          totalCents: found.totalCents,
          vatNote: found.vatNote,
          orderReference: found.orderReference,
          transfer,
          url: `${siteUrl(CATALOG_SITE, getEnv())}${companyOrderHref(found.id)}`,
        }),
    });
    return { output: { sent: true } };
  },
};

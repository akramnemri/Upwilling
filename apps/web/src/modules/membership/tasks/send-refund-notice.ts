import type { Payload, TaskConfig } from "payload";

import { findOrder } from "../../commerce/server";
import { sendSiteEmail } from "../../notifications";
import { formatEuros, MEMBERSHIP_SITE } from "../definitions";
import { idOf } from "../services/member-lock";
import { refundEmail } from "./payment-emails";
import { REFUND_NOTICE_TASK } from "./queue";

/** Tells the payer that their payment gave nothing and must be refunded. */
async function sendRefundNotice(payload: Payload, membershipId: number): Promise<boolean> {
  const { tenant, orderReference, amountCents, toRefund } = await payload.findByID({
    collection: "memberships",
    id: membershipId,
    depth: 0,
    overrideAccess: true,
  });
  const tenantId = idOf(tenant);
  const order = tenantId === null ? null : await findOrder(payload, tenantId, orderReference);
  if (toRefund !== true || !order?.customerEmail) {
    return false;
  }
  await sendSiteEmail(payload, {
    site: MEMBERSHIP_SITE,
    to: order.customerEmail,
    content: (siteName) =>
      refundEmail({ siteName, amount: formatEuros(amountCents), orderReference }),
  });
  return true;
}

/** Worker: the email of a payment « à rembourser » (Task 5.5 PR B). Retried like `sendEmail`. Runs as the system. */
export const refundNoticeTask: TaskConfig<"refundNotice"> = {
  slug: REFUND_NOTICE_TASK,
  label: "Prévenir d’un paiement à rembourser",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [{ name: "membershipId", type: "number", required: true }],
  outputSchema: [{ name: "sent", type: "checkbox", required: true }],
  handler: async ({ input, req }) => ({
    output: { sent: await sendRefundNotice(req.payload, input.membershipId) },
  }),
};

import type { PayloadRequest } from "payload";

import type { OrderStatusHandler } from "../jobs/process-stripe-event";
import { lockOrder, updateLockedOrder } from "./orders";

export type ReceivedPayment =
  /** Saved with whatever the handlers did. */
  | "recorded"
  /** Paid already, by this very click sent twice or by any other payment. */
  | "alreadyPaid"
  | "amountDiffers";

/**
 * Records money that did not come through Stripe (Task 7.3, ADR-042): a transfer seen on the bank account. In the caller's
 * transaction. The order's lock and its state make it happen once, whatever else pays or cancels at the same moment; the same
 * handlers as for a card then give what was bought. A cancelled order takes it too: money received is never ignored.
 *
 * The caller has checked who acts, and that this order may be paid this way.
 */
export async function recordReceivedPayment(
  req: PayloadRequest,
  payment: { tenantId: number; reference: string; amountCents: number; receivedAt: Date },
  handlers: readonly OrderStatusHandler[],
): Promise<ReceivedPayment> {
  const { tenantId, reference, amountCents, receivedAt } = payment;
  const order = await lockOrder(req, tenantId, reference);
  if (order.status === "paid" || order.status === "processing") {
    return "alreadyPaid";
  }
  if (order.totalCents !== amountCents || order.currency !== "eur") {
    return "amountDiffers";
  }
  await updateLockedOrder(req, order, { status: "paid", paidAt: receivedAt.toISOString() });
  for (const handler of handlers) {
    await handler(req, { tenantId, order, status: "paid", paidAt: receivedAt });
  }
  return "recorded";
}

import type { Payload, TaskConfig } from "payload";

import { lockOrder } from "../services/orders";
import { isHandledEvent, nextStatus } from "../services/order-status";
import { inTransaction } from "../services/transaction";

export const PROCESS_STRIPE_EVENT_TASK = "processStripeEvent";

/**
 * Applies one stored Stripe event to its order. Runs as the system in the worker: Stripe's signature was checked on
 * receipt and the event is tied to its site, so the order is only searched on that site. The order's lock and the
 * event's `processedAt` make it safe to run twice, or at the same time as another event of the same order.
 *
 * What a paid order gives (a membership, Task 5.5) belongs where the status becomes `paid`, in this transaction:
 * the payment and what it bought are saved together, once.
 */
export async function processStripeEvent(payload: Payload, eventRecordId: number): Promise<void> {
  await inTransaction(payload, async (req) => {
    const found = await payload.findByID({
      collection: "stripe-events",
      id: eventRecordId,
      depth: 0,
      overrideAccess: true,
      req,
    });
    const tenantId = found.tenant;
    if (typeof tenantId !== "number" || !isHandledEvent(found.type)) {
      throw new Error(`stripe event ${found.eventId} cannot be processed`);
    }
    const order = await lockOrder(req, tenantId, found.orderReference);
    // Read again now that the lock is held: another run may have finished in between.
    const event = await payload.findByID({
      collection: "stripe-events",
      id: eventRecordId,
      depth: 0,
      overrideAccess: true,
      req,
    });
    if (event.processedAt) {
      return;
    }
    if (event.amountCents !== order.totalCents || event.currency !== order.currency) {
      // Never guess with money: the job ends « En erreur » for a human to look at.
      throw new Error(
        `stripe event ${event.eventId}: amount differs from order ${order.reference}`,
      );
    }

    const status = nextStatus(order.status, {
      type: found.type,
      paymentStatus: event.paymentStatus,
    });
    if (status !== order.status) {
      await payload.update({
        collection: "orders",
        id: order.id,
        data: {
          status,
          stripeSessionId: event.sessionId,
          ...(status === "paid" ? { paidAt: new Date().toISOString() } : {}),
        },
        depth: 0,
        overrideAccess: true,
        req,
      });
    }
    await payload.update({
      collection: "stripe-events",
      id: event.id,
      data: { processedAt: new Date().toISOString(), outcome: `${order.status} -> ${status}` },
      depth: 0,
      overrideAccess: true,
      req,
    });
  });
}

export const processStripeEventTask: TaskConfig<"processStripeEvent"> = {
  slug: PROCESS_STRIPE_EVENT_TASK,
  label: "Traiter un paiement Stripe",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 10_000 } },
  inputSchema: [{ name: "eventRecordId", type: "number", required: true }],
  handler: async ({ input, req }) => {
    await processStripeEvent(req.payload, input.eventRecordId);
    return { output: {} };
  },
};

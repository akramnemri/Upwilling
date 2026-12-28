import type { Payload, PayloadRequest, TaskConfig } from "payload";

import type { Order } from "../../../payload-types";
import { lockOrder, updateLockedOrder } from "../services/orders";
import { isHandledEvent, nextStatus, type OrderStatus } from "../services/order-status";
import { inTransaction } from "../services/transaction";

export const PROCESS_STRIPE_EVENT_TASK = "processStripeEvent";

export type OrderStatusChange = {
  tenantId: number;
  order: Pick<Order, "id" | "reference">;
  status: OrderStatus;
  /** When the payment was recorded: set with `paid` only. */
  paidAt: Date | null;
};

/**
 * Told of every change of an order's status, in the same transaction and with the order locked: the payment and what
 * it bought are saved together, or not at all. A handler ignores the orders that are not its own. It throws only for a
 * real fault, which undoes the payment's processing until the job runs again: « cannot be given, to refund » is a
 * result to save, not an error. The configuration lists the handlers, so this module knows nothing of what it sells.
 */
export type OrderStatusHandler = (req: PayloadRequest, change: OrderStatusChange) => Promise<void>;

/**
 * Applies one stored Stripe event to its order. Runs as the system in the worker: Stripe's signature was checked on
 * receipt and the event is tied to its site, so the order is only searched on that site. The order's lock and the
 * event's `processedAt` make it safe to run twice, or at the same time as another event of the same order.
 */
export async function processStripeEvent(
  payload: Payload,
  eventRecordId: number,
  handlers: readonly OrderStatusHandler[],
): Promise<void> {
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
      const paidAt = status === "paid" ? new Date() : null;
      await updateLockedOrder(req, order, {
        status,
        stripeSessionId: event.sessionId,
        ...(paidAt === null ? {} : { paidAt: paidAt.toISOString() }),
      });
      for (const handler of handlers) {
        await handler(req, { tenantId, order, status, paidAt });
      }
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

export const processStripeEventTask = (
  handlers: readonly OrderStatusHandler[],
): TaskConfig<"processStripeEvent"> => ({
  slug: PROCESS_STRIPE_EVENT_TASK,
  label: "Traiter un paiement Stripe",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 10_000 } },
  inputSchema: [{ name: "eventRecordId", type: "number", required: true }],
  handler: async ({ input, req }) => {
    await processStripeEvent(req.payload, input.eventRecordId, handlers);
    return { output: {} };
  },
});

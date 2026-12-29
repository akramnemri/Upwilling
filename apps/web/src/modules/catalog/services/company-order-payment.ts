import type { PayloadRequest } from "payload";

import { getLogger } from "../../../lib/logger";
import type { CompanyOrder } from "../../../payload-types";
import type { OrderStatusHandler } from "../../commerce/server";
import { moveCompanyOrder, readCompanyOrder } from "./company-order-state";
import { confirmCompanySeats, lockSession, releaseCompanySeats } from "./seats";

export type ConfirmedSeats = { companyOrderId: number; tenantId: number; sessionId: number };
/**
 * Told when a company's seats are paid and confirmed, once, in the same transaction. The configuration lists the
 * handlers (payload.config.ts).
 */
export type ConfirmedSeatsHandler = (req: PayloadRequest, seats: ConfirmedSeats) => Promise<void>;

async function findByOrder(
  req: PayloadRequest,
  tenantId: number,
  orderReference: string,
): Promise<CompanyOrder | null> {
  const { docs } = await req.payload.find({
    collection: "company-orders",
    where: {
      and: [{ tenant: { equals: tenantId } }, { orderReference: { equals: orderReference } }],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  return docs[0] ?? null;
}

/**
 * Confirms the seats of a paid order, or frees those of an unpaid one (Task 7.1). Called by the payment job, and by a
 * manager who records a transfer (company-transfers.ts), for every order whose status changes, in its transaction and with
 * the order locked; registered in payload.config.ts. Runs as the system.
 *
 * Paid without its seats (their deadline passed, the buyer or the academy cancelled): « à rembourser », saved with the
 * payment.
 */
export const applyOrderToCompanySeats =
  (handlers: readonly ConfirmedSeatsHandler[]): OrderStatusHandler =>
  async (req, { tenantId, order: { reference }, status, paidAt }) => {
    const found = await findByOrder(req, tenantId, reference);
    if (found === null) {
      // Another kind of order.
      return;
    }
    const sessionId = typeof found.session === "object" ? found.session.id : found.session;
    const session = await lockSession(req, sessionId);
    // Read again now that the lock is held.
    const order = await readCompanyOrder(req, found.id);
    if (session === null || order === null) {
      throw new Error(`company order ${String(found.id)} or its session disappeared`);
    }
    const now = new Date();

    if (status === "cancelled" || status === "payment_failed") {
      if (order.status === "pending_payment") {
        await moveCompanyOrder(req, order, "cancelled");
        await releaseCompanySeats(req, session, order.id, now);
      }
      return;
    }
    // `processing` cannot happen on a page that only takes cards; if it did, the seats would keep their deadline.
    if (status !== "paid" || paidAt === null) {
      return;
    }

    const log = getLogger().child({
      operation: "catalog.companyOrderPayment",
      companyOrderId: order.id,
      orderReference: reference,
    });
    const seats = { companyOrderId: order.id, seats: order.seats };
    if (
      order.status === "pending_payment" &&
      (await confirmCompanySeats(req, sessionId, seats, now))
    ) {
      await moveCompanyOrder(req, order, "confirmed", { paidAt, message: "confirmed" });
      for (const handler of handlers) {
        await handler(req, { companyOrderId: order.id, tenantId, sessionId });
      }
      log.info("company seats confirmed");
      return;
    }
    await moveCompanyOrder(req, order, "to_refund", { paidAt, message: "seatsLost" });
    await releaseCompanySeats(req, session, order.id, now);
    log.warn("company order paid without its seats: to refund");
  };

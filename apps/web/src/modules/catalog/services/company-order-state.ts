import type { PayloadRequest } from "payload";

import type { CompanyOrder } from "../../../payload-types";
import { canMoveCompanyOrder, type CompanyOrderStatus } from "../company-orders/definitions";
import { queueCompanyInvoice } from "../tasks/queue-company-invoice";
import {
  queueCompanyOrderNotice,
  type CompanyOrderMessage,
} from "../tasks/queue-seat-notification";
import { countOrderChange, type CancelReason } from "./purchase-events";

/**
 * Changes of a company order (Task 7.1). Same rule as for the seats: only with its session locked (`seats.ts`), then read
 * again. Where the payment's order must be locked too, that lock comes first (commerce's payment job): never lock an order
 * while holding a session, or two operations could wait for each other forever.
 */
export async function readCompanyOrder(
  req: PayloadRequest,
  id: number,
): Promise<CompanyOrder | null> {
  return req.payload.findByID({
    collection: "company-orders",
    id,
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
    req,
  });
}

/** The only way a company order changes state. */
export async function moveCompanyOrder(
  req: PayloadRequest,
  order: CompanyOrder,
  to: CompanyOrderStatus,
  {
    paidAt,
    message,
    cancelReason = "expired",
  }: { paidAt?: Date; message?: CompanyOrderMessage; cancelReason?: CancelReason } = {},
): Promise<void> {
  if (!canMoveCompanyOrder(order.status, to)) {
    throw new Error(`company order ${order.id} cannot go from ${order.status} to ${to}`);
  }
  await req.payload.update({
    collection: "company-orders",
    id: order.id,
    data: { status: to, ...(paidAt === undefined ? {} : { paidAt: paidAt.toISOString() }) },
    depth: 0,
    overrideAccess: true,
    req,
  });
  if (message !== undefined) {
    await queueCompanyOrderNotice(req, order.id, message);
  }
  // An invoice, its payment, or a credit note for the invoice already made. An order by card that was never confirmed has none.
  if (to === "confirmed" || order.status === "confirmed" || order.paymentMethod === "transfer") {
    await queueCompanyInvoice(req, order.id);
  }
  await countOrderChange(req, order, to, cancelReason);
}

/** Their seats were kept until the deadline and nobody paid: the orders are over too. */
export async function closeOverdueCompanyOrders(
  req: PayloadRequest,
  ids: Iterable<number>,
): Promise<void> {
  for (const id of ids) {
    const order = await readCompanyOrder(req, id);
    if (order?.status === "pending_payment") {
      await moveCompanyOrder(req, order, "cancelled");
    }
  }
}

/** The academy cancelled the session: what was paid is owed back, the rest is over. The buyer is told either way. */
export async function cancelOrdersOfSession(req: PayloadRequest, sessionId: number): Promise<void> {
  const { docs } = await req.payload.find({
    collection: "company-orders",
    where: {
      and: [
        { session: { equals: sessionId } },
        { status: { in: ["pending_payment", "confirmed"] } },
      ],
    },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });
  for (const order of docs) {
    await (order.status === "confirmed"
      ? moveCompanyOrder(req, order, "to_refund", { message: "sessionCancelledToRefund" })
      : moveCompanyOrder(req, order, "cancelled", {
          message: "sessionCancelled",
          cancelReason: "session_cancelled",
        }));
  }
}

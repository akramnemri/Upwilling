import type { PayloadRequest } from "payload";

import type { CompanyOrder, PublicSession } from "../../../payload-types";
// Not through analytics/server: the payment job runs in the worker, without Next.js (see record-event.ts).
import type { AnalyticsEvent } from "../../analytics/definitions";
import { recordEvent } from "../../analytics/services/record-event";
import type { CompanyOrderStatus } from "../company-orders/definitions";
import { CATALOG_SITE } from "../definitions";
import type { CancelReason, PaidReduction, RefundReason } from "../funnel/report";

/**
 * Counts the steps of a company's order (Task 7.5; DA-02, ADR-040). Every call takes the `req` of the change it counts: a
 * retried webhook, job or click that changes nothing counts nothing. A failure to count is logged and forgotten.
 *
 * No buyer, company, order, code or amount. Everything is dated with the day the order was placed, so that the steps of one
 * month are about the same orders.
 */

export type { CancelReason };

const idOf = (relation: number | { id: number }): number =>
  typeof relation === "object" ? relation.id : relation;

/** Through the database adapter: a failed `payload.find` would undo the caller's whole transaction. */
async function describe(req: PayloadRequest, order: CompanyOrder) {
  const session = await req.payload.db.findOne<PublicSession>({
    collection: "public-sessions",
    where: { id: { equals: idOf(order.session) } },
    select: { training: true },
    req,
  });
  if (session === null) {
    throw new Error("the session of the order is missing");
  }
  const reduction: PaidReduction = order.reductionKind ?? "none";
  const about = {
    training: idOf(session.training),
    session: session.id,
    seats: order.seats,
    payment: order.paymentMethod,
  };
  return {
    unpaid: { ...about, reduced: Boolean(order.reductionKind) },
    paid: { ...about, reduction },
  };
}

const record = (
  req: PayloadRequest,
  order: CompanyOrder,
  toEvent: (about: Awaited<ReturnType<typeof describe>>) => AnalyticsEvent,
): Promise<void> =>
  recordEvent(
    req,
    CATALOG_SITE,
    async () => toEvent(await describe(req, order)),
    new Date(order.createdAt),
  );

/** The order is saved with its seats, or its payment page is open for the first time. */
export const countOrderStep = (
  req: PayloadRequest,
  order: CompanyOrder,
  name: "order_placed" | "order_payment_opened",
): Promise<void> => record(req, order, ({ unpaid }) => ({ name, properties: unpaid }));

/** Why money must be given back, from the state the order was in. */
const REFUND_REASONS: Readonly<Record<CompanyOrderStatus, RefundReason>> = {
  pending_payment: "seats_lost",
  cancelled: "paid_after_cancellation",
  confirmed: "session_cancelled",
  // Never: nothing leaves this state.
  to_refund: "seats_lost",
};

/** The order leaves the state it has in `order` for another one. */
export async function countOrderChange(
  req: PayloadRequest,
  order: CompanyOrder,
  to: CompanyOrderStatus,
  cancelReason: CancelReason,
): Promise<void> {
  switch (to) {
    case "confirmed":
      return record(req, order, ({ paid }) => ({ name: "order_paid", properties: paid }));
    case "cancelled":
      return record(req, order, ({ unpaid }) => ({
        name: "order_cancelled",
        properties: { ...unpaid, reason: cancelReason },
      }));
    case "to_refund":
      return record(req, order, ({ paid }) => ({
        name: "order_to_refund",
        properties: { ...paid, reason: REFUND_REASONS[order.status] },
      }));
    case "pending_payment":
      // An order is born in this state (`order_placed`).
      return;
  }
}

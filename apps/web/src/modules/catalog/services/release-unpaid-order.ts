import type { Payload } from "payload";

import type { CompanyOrder } from "../../../payload-types";
import { inTransaction } from "../../commerce/server";
import { moveCompanyOrder, readCompanyOrder } from "./company-order-state";
import type { CancelReason } from "./purchase-events";
import { lockSession, releaseCompanySeats } from "./seats";

// Apart from company-orders.ts because the worker needs it too: that file reads the site's pages, so Next.js.

const relationId = (relation: number | { id: number }): number =>
  typeof relation === "object" ? relation.id : relation;

export type CancelledOrder =
  | { ok: true }
  /** `paid`: too late, the money has arrived or is on its way. */
  | { ok: false; reason: "notFound" | "paid" };

/** Ends an order nobody has paid, for its buyer or for a manager who checked they may. */
export async function releaseUnpaidOrder(
  payload: Payload,
  found: Pick<CompanyOrder, "id" | "session">,
  cancelReason: CancelReason,
  now: Date,
): Promise<CancelledOrder> {
  return inTransaction(payload, async (req) => {
    const session = await lockSession(req, relationId(found.session));
    const order = await readCompanyOrder(req, found.id);
    if (session === null || order === null) {
      return { ok: false, reason: "notFound" };
    }
    if (order.status === "pending_payment") {
      await moveCompanyOrder(req, order, "cancelled", { cancelReason });
      await releaseCompanySeats(req, session, order.id, now);
    }
    // Otherwise the webhook of the closed page, or a payment at the very last moment, came first.
    return order.status === "confirmed" || order.status === "to_refund"
      ? { ok: false, reason: "paid" }
      : { ok: true };
  });
}

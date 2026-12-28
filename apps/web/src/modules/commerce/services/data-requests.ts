import type { Payload, Where } from "payload";

import type { Order } from "../../../payload-types";
import { lockOrder, updateLockedOrder } from "./orders";
import { inTransaction } from "./transaction";

const NEVER_PAID: Order["status"][] = ["cancelled", "payment_failed"];

const ordersOf = (tenantId: number, email: string): Where => ({
  and: [
    { tenant: { equals: tenantId } },
    { customerEmail: { equals: email.trim().toLowerCase() } },
  ],
});

/** Everything one site's orders hold about a person (data access request). System read, for a super admin's use. */
export async function exportOrders(
  payload: Payload,
  tenantId: number,
  email: string,
): Promise<Order[]> {
  const { docs } = await payload.find({
    collection: "orders",
    where: ordersOf(tenantId, email),
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs;
}

/**
 * Erases the person from their orders that were never paid, and returns how many were kept: a paid order (or one
 * being paid) is an accounting record. How long to keep each is for the PO and the accountant to confirm.
 */
export async function anonymizeOrders(
  payload: Payload,
  tenantId: number,
  email: string,
): Promise<{ anonymized: number; kept: number }> {
  let anonymized = 0;
  for (const { reference } of await exportOrders(payload, tenantId, email)) {
    await inTransaction(payload, async (req) => {
      // The state is read under the lock: a late payment may be turning this order into an accounting record.
      const order = await lockOrder(req, tenantId, reference);
      if (NEVER_PAID.includes(order.status)) {
        await updateLockedOrder(req, order, { customerName: null, customerEmail: null });
        anonymized += 1;
      }
    });
  }
  const { totalDocs: kept } = await payload.count({
    collection: "orders",
    where: ordersOf(tenantId, email),
    overrideAccess: true,
  });
  return { anonymized, kept };
}

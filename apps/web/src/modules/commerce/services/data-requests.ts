import type { Payload, Where } from "payload";

import type { Order } from "../../../payload-types";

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
  const { docs } = await payload.update({
    collection: "orders",
    where: { and: [ordersOf(tenantId, email), { status: { in: NEVER_PAID } }] },
    data: { customerName: null, customerEmail: null },
    depth: 0,
    overrideAccess: true,
  });
  const { totalDocs: kept } = await payload.count({
    collection: "orders",
    where: ordersOf(tenantId, email),
    overrideAccess: true,
  });
  return { anonymized: docs.length, kept };
}

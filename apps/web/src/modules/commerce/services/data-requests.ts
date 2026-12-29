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

async function eraseIfNeverPaid(
  payload: Payload,
  tenantId: number,
  reference: string,
): Promise<boolean> {
  return inTransaction(payload, async (req) => {
    // The state is read under the lock: a late payment may be turning this order into an accounting record.
    const order = await lockOrder(req, tenantId, reference);
    if (!NEVER_PAID.includes(order.status)) {
      return false;
    }
    await updateLockedOrder(req, order, { customerName: null, customerEmail: null });
    return true;
  });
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
    if (await eraseIfNeverPaid(payload, tenantId, reference)) {
      anonymized += 1;
    }
  }
  const { totalDocs: kept } = await payload.count({
    collection: "orders",
    where: ordersOf(tenantId, email),
    overrideAccess: true,
  });
  return { anonymized, kept };
}

/**
 * Erases the people of the orders of one kind (`referencePrefix`) never paid and older than `before` (counted from their creation,
 * or from their last change with `since`): refused or
 * abandoned. System operation of the worker, on every site. An order still waiting for its payment is left alone and named in
 * `undecided`. One transaction per order, so a failure on one does not hold back the others. `limit`: the most orders to erase.
 */
export async function eraseUnpaidCustomers(
  payload: Payload,
  {
    referencePrefix,
    before,
    since = "createdAt",
    limit = Number.POSITIVE_INFINITY,
  }: {
    referencePrefix: string;
    before: Date;
    since?: "createdAt" | "updatedAt";
    limit?: number;
  },
): Promise<{ erased: number; undecided: string[] }> {
  const { docs } = await payload.find({
    collection: "orders",
    where: {
      and: [
        { reference: { contains: referencePrefix } },
        { [since]: { less_than: before.toISOString() } },
        { status: { not_equals: "paid" } },
        // Already erased otherwise.
        { customerEmail: { exists: true } },
      ],
    },
    select: { reference: true, status: true, tenant: true },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  let erased = 0;
  const undecided: string[] = [];
  const failures: unknown[] = [];
  for (const { reference, status, tenant } of docs) {
    if (!reference.startsWith(referencePrefix) || typeof tenant !== "number") {
      continue;
    }
    if (!NEVER_PAID.includes(status)) {
      undecided.push(reference);
      continue;
    }
    if (erased + failures.length >= limit) {
      continue;
    }
    try {
      if (await eraseIfNeverPaid(payload, tenant, reference)) {
        erased += 1;
      }
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `${failures.length} unpaid orders could not be erased`, {
      cause: failures[0],
    });
  }
  return { erased, undecided };
}

import type { Payload, Where } from "payload";

import type { CompanyOrder } from "../../../payload-types";
import { eraseUnpaidCustomers, inTransaction } from "../../commerce/server";
import { getLogger } from "../../../lib/logger";
import { COMPANY_ORDER_PREFIX, UNPAID_ORDER_RETENTION_DAYS } from "../company-orders/definitions";
import { readCompanyOrder } from "./company-order-state";
import { lockSession } from "./seats";

/** Personal data of the company orders (Task 7.1, 02_CODING_STANDARDS.md §8). System operations. */

const DAY_MS = 24 * 60 * 60 * 1000;

/** What is erased. The rest (session, seats, amount to pay) says nothing about anybody. */
const NOBODY = {
  companyName: null,
  siren: null,
  billingAddress: null,
  contactName: null,
  participants: [],
  // « Tarif membre » says something about the buyer; an order nobody paid needs none of it.
  reductionKind: null,
  reductionLabel: null,
  reductionUnitCents: null,
  reductionCode: null,
  promoCode: null,
  purchaseOrderNumber: null,
} satisfies Partial<CompanyOrder>;

/** `cancelled` only: anything else was paid, or may still be. Read again under the lock, as a late payment may arrive. */
async function eraseIfCancelled(payload: Payload, order: CompanyOrder): Promise<boolean> {
  const sessionId = typeof order.session === "object" ? order.session.id : order.session;
  return inTransaction(payload, async (req) => {
    await lockSession(req, sessionId);
    if ((await readCompanyOrder(req, order.id))?.status !== "cancelled") {
      return false;
    }
    await payload.update({
      collection: "company-orders",
      id: order.id,
      data: NOBODY,
      depth: 0,
      overrideAccess: true,
      req,
    });
    return true;
  });
}

async function find(payload: Payload, where: Where): Promise<CompanyOrder[]> {
  const { docs } = await payload.find({
    collection: "company-orders",
    where,
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs;
}

async function eraseAll(payload: Payload, orders: readonly CompanyOrder[]): Promise<number> {
  let erased = 0;
  const failures: unknown[] = [];
  for (const order of orders) {
    try {
      erased += (await eraseIfCancelled(payload, order)) ? 1 : 0;
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `${String(failures.length)} orders could not be erased`, {
      cause: failures[0],
    });
  }
  return erased;
}

/**
 * Worker, daily: erases the company, the contact and the participants of the orders nobody paid, here and on commerce's order,
 * thirty days after they ended: a transfer may be awaited longer than that. An invoice and its credit note keep what they say.
 * One still waiting for its payment is left alone: a warning says so, for a human to look at. Returns how many were erased.
 */
export async function eraseUnpaidCompanyOrders(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const before = new Date(now.getTime() - UNPAID_ORDER_RETENTION_DAYS * DAY_MS);
  const { undecided } = await eraseUnpaidCustomers(payload, {
    referencePrefix: COMPANY_ORDER_PREFIX,
    before,
    since: "updatedAt",
  });
  // By transfer, waiting this long is normal: they end by themselves.
  const { totalDocs: awaited } = await payload.count({
    collection: "company-orders",
    where: {
      and: [
        { orderReference: { in: undecided } },
        { paymentMethod: { equals: "transfer" } },
        { status: { equals: "pending_payment" } },
      ],
    },
    overrideAccess: true,
  });
  if (undecided.length > awaited) {
    getLogger().warn(
      { operation: "catalog.eraseUnpaidCompanyOrders", undecided: undecided.length - awaited },
      "old company orders still wait for a payment: check them in Stripe",
    );
  }
  return eraseAll(
    payload,
    await find(payload, {
      and: [
        { status: { equals: "cancelled" } },
        { updatedAt: { less_than: before.toISOString() } },
        // Already erased otherwise.
        { contactName: { exists: true } },
      ],
    }),
  );
}

/** The orders a person made, or takes part in. */
const about = (tenantId: number, person: { userId: number | null; email: string }): Where => ({
  and: [
    { tenant: { equals: tenantId } },
    {
      or: [
        { "participants.email": { equals: person.email.trim().toLowerCase() } },
        ...(person.userId === null ? [] : [{ buyer: { equals: person.userId } }]),
      ],
    },
  ],
});

/**
 * Data access request. For a future super admin screen, which must check its user first. An order names other participants:
 * give the person their own lines only. The buyer's email is on commerce's order (`exportOrders`).
 */
export const exportCompanyOrders = (
  payload: Payload,
  tenantId: number,
  person: { userId: number | null; email: string },
): Promise<CompanyOrder[]> => find(payload, about(tenantId, person));

/** Erases a person's unpaid orders, and says how many were kept: a paid one belongs to the accounts and the training file. */
export async function anonymizeCompanyOrders(
  payload: Payload,
  tenantId: number,
  person: { userId: number | null; email: string },
): Promise<{ anonymized: number; kept: number }> {
  const orders = await find(payload, about(tenantId, person));
  const anonymized = await eraseAll(payload, orders);
  return { anonymized, kept: orders.length - anonymized };
}

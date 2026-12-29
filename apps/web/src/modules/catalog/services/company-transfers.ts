import type { Payload } from "payload";

import { getLogger } from "../../../lib/logger";
import type { CompanyOrder } from "../../../payload-types";
import { dayToDate, parisDay, type Day } from "../../commerce";
import {
  inTransaction,
  recordReceivedPayment,
  type OrderStatusHandler,
} from "../../commerce/server";
import type { CompanyOrderStatus } from "../company-orders/definitions";
import { addDays, REMIND_BEFORE_DAYS, transferReminder } from "../company-orders/transfer";
import { queueCompanyOrderNotice } from "../tasks/queue-seat-notification";
import { readCompanyOrder } from "./company-order-state";
import { releaseUnpaidOrder, type CancelledOrder } from "./release-unpaid-order";
import { lockSession } from "./seats";

/**
 * Orders paid by transfer, once placed (Task 7.3; AC-08, ADR-042): what a manager of the academy does with them, and the
 * reminders of the worker. The end of an unpaid one needs nothing here: its seats have a deadline like any others
 * (seats.ts).
 *
 * Runs as the system: the caller has checked that a manager of the academy asks (company-transfer-endpoints.ts).
 */

const relationId = (relation: number | { id: number }): number =>
  typeof relation === "object" ? relation.id : relation;

const findTransferOrder = async (
  payload: Payload,
  companyOrderId: number,
): Promise<CompanyOrder | null> => {
  const order = await payload.findByID({
    collection: "company-orders",
    id: companyOrderId,
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
  });
  return order?.paymentMethod === "transfer" ? order : null;
};

export type RecordedTransfer =
  /** `confirmed`, or `to_refund` when the seats were no longer kept. */
  | { ok: true; status: CompanyOrderStatus }
  | {
      ok: false;
      reason:
        /** Unknown, or paid by card: only Stripe confirms those. */
        | "notFound"
        /** After today, or before the order. */
        | "wrongDay"
        | "amountDiffers"
        | "alreadyPaid";
    };

/**
 * The money of an order is on the academy's account. Once, whatever happens at the same moment: see `recordReceivedPayment`.
 * `handlers` are those of a payment by card, so what follows is the same.
 */
export async function recordTransfer(
  payload: Payload,
  companyOrderId: number,
  received: { amountCents: number; receivedOn: Day; managerId: number },
  handlers: readonly OrderStatusHandler[],
  now: Date = new Date(),
): Promise<RecordedTransfer> {
  const found = await findTransferOrder(payload, companyOrderId);
  if (found === null) {
    return { ok: false, reason: "notFound" };
  }
  const { amountCents, receivedOn, managerId } = received;
  if (receivedOn > parisDay(now) || receivedOn < parisDay(new Date(found.createdAt))) {
    return { ok: false, reason: "wrongDay" };
  }
  const result = await inTransaction(payload, async (req): Promise<RecordedTransfer> => {
    const payment = {
      tenantId: relationId(found.tenant ?? 0),
      reference: found.orderReference,
      amountCents,
      receivedAt: dayToDate(receivedOn),
    };
    const outcome = await recordReceivedPayment(req, payment, handlers);
    if (outcome !== "recorded") {
      return { ok: false, reason: outcome };
    }
    // The handlers hold the session until the end of this transaction.
    const order = await readCompanyOrder(req, found.id);
    if (!order?.paidAt) {
      throw new Error(`the transfer of company order ${found.id} changed nothing`);
    }
    await req.payload.update({
      collection: "company-orders",
      id: order.id,
      data: { paymentRecordedBy: managerId, paymentRecordedAt: now.toISOString() },
      depth: 0,
      overrideAccess: true,
      req,
    });
    return { ok: true, status: order.status };
  });
  getLogger().info(
    {
      operation: "catalog.recordTransfer",
      companyOrderId,
      managerId,
      outcome: result.ok ? result.status : result.reason,
    },
    "transfer recorded by a manager, or refused",
  );
  return result;
}

/** A manager ends an order whose transfer will not come. */
export async function cancelAwaitedTransfer(
  payload: Payload,
  companyOrderId: number,
  managerId: number,
  now: Date = new Date(),
): Promise<CancelledOrder> {
  const found = await findTransferOrder(payload, companyOrderId);
  if (found === null) {
    return { ok: false, reason: "notFound" };
  }
  // For the statistics, an unpaid order, not a buyer who gave up.
  const result = await releaseUnpaidOrder(payload, found, "expired", now);
  getLogger().info(
    { operation: "catalog.cancelAwaitedTransfer", companyOrderId, managerId, ok: result.ok },
    "order by transfer cancelled by a manager, or refused",
  );
  return result;
}

/**
 * Worker, daily: reminds the buyers whose transfer is due soon or late, and tells the academy to look at its account. Each
 * once: the reminder is noted on the order in the transaction that queues its email. Returns how many orders got one.
 */
export async function remindAwaitedTransfers(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const today = parisDay(now);
  const { docs } = await payload.find({
    collection: "company-orders",
    where: {
      and: [
        { status: { equals: "pending_payment" } },
        { paymentMethod: { equals: "transfer" } },
        { lateReminderAt: { exists: false } },
        { dueOn: { less_than_equal: dayToDate(addDays(today, REMIND_BEFORE_DAYS)).toISOString() } },
        // Their seats are about to be freed: too late to ask for a payment.
        { heldUntil: { greater_than_equal: dayToDate(today).toISOString() } },
      ],
    },
    select: { session: true },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  let reminded = 0;
  for (const { id, session } of docs) {
    const isReminded = await inTransaction(payload, async (req) => {
      await lockSession(req, relationId(session));
      const order = await readCompanyOrder(req, id);
      if (order?.status !== "pending_payment" || !order.dueOn) {
        return false;
      }
      const reminder = transferReminder(
        {
          dueOn: parisDay(new Date(order.dueOn)),
          orderedOn: parisDay(new Date(order.createdAt)),
          remindedDueSoon: Boolean(order.dueSoonReminderAt),
          remindedLate: Boolean(order.lateReminderAt),
        },
        today,
      );
      if (reminder === null) {
        return false;
      }
      const isLate = reminder === "late";
      await req.payload.update({
        collection: "company-orders",
        id,
        data: { [isLate ? "lateReminderAt" : "dueSoonReminderAt"]: now.toISOString() },
        depth: 0,
        overrideAccess: true,
        req,
      });
      await queueCompanyOrderNotice(req, id, isLate ? "transferLate" : "transferDueSoon");
      if (isLate) {
        await queueCompanyOrderNotice(req, id, "transferToCheck");
      }
      return true;
    });
    reminded += isReminded ? 1 : 0;
  }
  return reminded;
}

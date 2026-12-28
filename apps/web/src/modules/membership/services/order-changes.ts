import type { PayloadRequest } from "payload";

import { getLogger } from "../../../lib/logger";
import type { Membership } from "../../../payload-types";
// Not through analytics/server, for the reason given in that file.
import { recordEvent } from "../../analytics/services/record-event";
import type { OrderStatusHandler } from "../../commerce/server";
import { MEMBERSHIP_SITE, placeFor } from "../definitions";
import { periodEnd } from "../membership-dates";
import { queueReceipt, queueRefundNotice } from "../tasks/queue";
import {
  findMemberships,
  idOf,
  lockMember,
  moveMembership,
  settleMemberships,
} from "./member-lock";

async function findByOrder(
  req: PayloadRequest,
  tenantId: number,
  orderReference: string,
): Promise<Membership | null> {
  const { docs } = await req.payload.find({
    collection: "memberships",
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
 * Gives a paid membership, or closes an unpaid one (Task 5.5). Called by the payment job for every order whose status
 * changes, in its transaction and with the order locked; registered in payload.config.ts. Runs as the system.
 */
export const applyOrderToMembership: OrderStatusHandler = async (
  req,
  { tenantId, order, status, paidAt },
) => {
  const found = await findByOrder(req, tenantId, order.reference);
  if (found === null) {
    // Another kind of order.
    return;
  }
  const memberId = idOf(found.member);
  await lockMember(req, memberId);
  // Read again now that the lock is held: the person may have changed plan in between.
  const membership = await findByOrder(req, tenantId, order.reference);
  if (membership === null) {
    throw new Error(`membership ${found.id} disappeared`);
  }

  if (status === "cancelled" || status === "payment_failed") {
    if (membership.status === "pending_payment") {
      await moveMembership(req, membership, "cancelled");
    }
    return;
  }
  // `processing`: a delayed payment, the membership still waits for it.
  if (status !== "paid" || paidAt === null) {
    return;
  }

  const { active } = await settleMemberships(req, tenantId, memberId, paidAt);
  const place =
    memberId === null
      ? // The account was deleted meanwhile: nobody to give it to.
        { kind: "refund" as const }
      : placeFor({ renewalOf: idOf(membership.renewalOf) }, active, paidAt);
  const log = getLogger().child({
    operation: "membership.payment",
    membershipId: membership.id,
    orderReference: order.reference,
  });
  if (place.kind === "refund") {
    await req.payload.update({
      collection: "memberships",
      id: membership.id,
      data: { status: "cancelled", toRefund: true, paidAt: paidAt.toISOString() },
      depth: 0,
      overrideAccess: true,
      req,
    });
    await queueRefundNotice(req, membership.id);
    log.warn("membership paid but not given: to refund");
    return;
  }
  // First, so that the person never has a membership and a payment awaited for the same thing.
  for (const other of await findMemberships(req, tenantId, memberId, ["pending_payment"])) {
    if (other.id !== membership.id) {
      await moveMembership(req, other, "cancelled");
    }
  }
  await moveMembership(req, membership, "active", {
    startsAt: place.startsAt.toISOString(),
    endsAt: periodEnd(place.startsAt, membership.durationMonths).toISOString(),
    paidAt: paidAt.toISOString(),
  });
  await queueReceipt(req, order.id);
  // Same transaction: a repeated webhook or job cannot count twice.
  await recordEvent(req, MEMBERSHIP_SITE, { name: "membership_activated" });
  log.info("membership activated");
};

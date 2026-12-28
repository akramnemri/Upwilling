import { getLogger } from "../../../lib/logger";
// Not through analytics/server, for the reason given in that file.
import { recordEvent } from "../../analytics/services/record-event";
import type { OrderStatusHandler } from "../../commerce/server";
import { MEMBERSHIP_SITE } from "../definitions";
import { canMoveDonation, type DonationStatus } from "../donations/rules";
import { queueReceipt } from "../tasks/queue";

/**
 * Records a paid donation, or closes an unpaid one (Task 5.6). Called by the payment job for every order whose status
 * changes, in its transaction; registered in payload.config.ts. Runs as the system. The order's lock, held by the caller, is
 * enough: a donation belongs to one order, and no two donations conflict.
 */
export const applyOrderToDonation: OrderStatusHandler = async (
  req,
  { tenantId, order, status, paidAt },
) => {
  const { docs } = await req.payload.find({
    collection: "donations",
    where: {
      and: [{ tenant: { equals: tenantId } }, { orderReference: { equals: order.reference } }],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  });
  const donation = docs[0];
  if (donation === undefined) {
    // Another kind of order.
    return;
  }
  let to: DonationStatus;
  if (status === "paid" && paidAt !== null) {
    to = "received";
  } else if (status === "cancelled" || status === "payment_failed") {
    to = "cancelled";
  } else {
    // `processing`: a delayed payment, the donation still waits for it.
    return;
  }
  if (donation.status === to) {
    return;
  }
  if (!canMoveDonation(donation.status, to)) {
    throw new Error(`donation ${donation.id} cannot go from ${donation.status} to ${to}`);
  }
  await req.payload.update({
    collection: "donations",
    id: donation.id,
    data: { status: to, ...(paidAt === null ? {} : { paidAt: paidAt.toISOString() }) },
    depth: 0,
    overrideAccess: true,
    req,
  });
  if (to === "received") {
    await queueReceipt(req, order.id);
    // Same transaction: a repeated webhook or job cannot count twice.
    await recordEvent(req, MEMBERSHIP_SITE, {
      name: "donation_received",
      properties: { kind: "one_off" },
    });
    getLogger().info(
      { operation: "donation.payment", donationId: donation.id, orderReference: order.reference },
      "donation received",
    );
  }
};

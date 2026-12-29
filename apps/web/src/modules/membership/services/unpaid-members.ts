import type { Payload, Where } from "payload";

import { getLogger } from "../../../lib/logger";
import { eraseUnpaidCustomers, inTransaction } from "../../commerce/server";
import { MAX_ERASED_PER_RUN, monthsAgo, RETENTION_MONTHS } from "../../core/retention";
import { MEMBERSHIP_REFERENCE_PREFIX } from "../definitions";
import { idOf, lockMember } from "./member-lock";

/**
 * Daily, once the PO confirms the period (`WAITING_STEPS`, jobs/daily-steps.ts): forgets who started a membership and never paid it (Task 9.1, DA-09): the name and email address on the order,
 * and the account on the membership. A membership that was paid, or is to refund, belongs to the accounts and stays. One still
 * waiting for its payment is left alone, as for the donations (unpaid-donors.ts): a warning says so. Returns how many orders and
 * memberships were emptied.
 */
export async function eraseUnpaidMembers(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const before = monthsAgo(now, RETENTION_MONTHS.unpaidMemberships);
  const { erased, undecided } = await eraseUnpaidCustomers(payload, {
    referencePrefix: MEMBERSHIP_REFERENCE_PREFIX,
    before,
    limit: MAX_ERASED_PER_RUN,
  });
  if (undecided.length > 0) {
    getLogger().warn(
      { operation: "membership.eraseUnpaidMembers", undecided: undecided.length },
      "old memberships still wait for a payment: their payers are not erased, check them in Stripe",
    );
  }
  return erased + (await detachMembers(payload, before));
}

async function detachMembers(payload: Payload, before: Date): Promise<number> {
  const neverPaid: Where = {
    and: [
      { status: { equals: "cancelled" } },
      { toRefund: { not_equals: true } },
      { paidAt: { exists: false } },
      { createdAt: { less_than: before.toISOString() } },
      { member: { exists: true } },
    ],
  };
  const { docs } = await payload.find({
    collection: "memberships",
    where: neverPaid,
    select: { member: true },
    sort: "id",
    depth: 0,
    limit: MAX_ERASED_PER_RUN,
    overrideAccess: true,
  });
  let detached = 0;
  for (const { id, member } of docs) {
    detached += await inTransaction(payload, async (req) => {
      await lockMember(req, idOf(member));
      // The conditions again, under the lock: a late payment may be giving this membership right now.
      const { docs: changed } = await payload.update({
        collection: "memberships",
        where: { and: [{ id: { equals: id } }, neverPaid] },
        data: { member: null },
        depth: 0,
        overrideAccess: true,
        req,
      });
      return changed.length;
    });
  }
  return detached;
}

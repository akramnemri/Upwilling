import type { Payload, Where } from "payload";

import type { Membership } from "../../../payload-types";
import { inTransaction } from "../../commerce/server";
import { findMemberships, lockMember } from "./member-lock";
import { findReceiptsByOrder } from "./receipts";

/**
 * Data subject requests (02_CODING_STANDARDS.md §8). System operations for a future super admin screen, which must check
 * its user first. The payer's name and email are on the orders: call commerce's `exportOrders` / `anonymizeOrders` too.
 */
export type ExportedMembership = Pick<
  Membership,
  "id" | "status" | "planName" | "amountCents" | "durationMonths" | "createdAt"
> & {
  toRefund: boolean;
  startsAt: string | null;
  endsAt: string | null;
  paidAt: string | null;
  receiptNumber: string | null;
};

const ofMember = (tenantId: number, userId: number): Where => ({
  and: [{ tenant: { equals: tenantId } }, { member: { equals: userId } }],
});

export async function exportMemberships(
  payload: Payload,
  tenantId: number,
  userId: number,
): Promise<ExportedMembership[]> {
  const { docs } = await payload.find({
    collection: "memberships",
    where: ofMember(tenantId, userId),
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  // The receipts' text is what is here and on the orders; the PDF can be downloaded from the account.
  const receipts = await findReceiptsByOrder(
    payload,
    tenantId,
    docs.map(({ orderReference }) => orderReference),
  );
  return docs.map((doc) => ({
    id: doc.id,
    status: doc.status,
    planName: doc.planName,
    amountCents: doc.amountCents,
    durationMonths: doc.durationMonths,
    createdAt: doc.createdAt,
    toRefund: doc.toRefund === true,
    startsAt: doc.startsAt ?? null,
    endsAt: doc.endsAt ?? null,
    paidAt: doc.paidAt ?? null,
    receiptNumber: receipts.get(doc.orderReference)?.number ?? null,
  }));
}

/**
 * Detaches the person from their memberships that were never paid, and returns how many were kept: a paid one (or one
 * being paid) belongs to the accounts and the register of members.
 */
export async function anonymizeMemberships(
  payload: Payload,
  tenantId: number,
  userId: number,
): Promise<{ anonymized: number; kept: number }> {
  return inTransaction(payload, async (req) => {
    await lockMember(req, userId);
    let anonymized = 0;
    for (const membership of await findMemberships(req, tenantId, userId, ["cancelled"])) {
      if (membership.toRefund !== true) {
        await payload.update({
          collection: "memberships",
          id: membership.id,
          data: { member: null },
          depth: 0,
          overrideAccess: true,
          req,
        });
        anonymized += 1;
      }
    }
    const { totalDocs: kept } = await payload.count({
      collection: "memberships",
      where: ofMember(tenantId, userId),
      overrideAccess: true,
      req,
    });
    return { anonymized, kept };
  });
}

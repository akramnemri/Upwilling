import type { Payload, TypedUser } from "payload";

import { findOrder } from "../../commerce/server";
import { canRenew, type MembershipStatus } from "../definitions";
import { idOf } from "./member-lock";
import { findReceiptsByOrder } from "./receipts";

/** What the pages show about plans and memberships (Task 5.5). Never cached: it is personal, or about money. */

export type OpenPlan = {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly amountCents: number;
  readonly durationMonths: number;
};

const MAX_PLANS = 20;

/** The plans on sale, read as a visitor whoever is logged in. */
export async function findOpenPlans(payload: Payload, tenantId: number): Promise<OpenPlan[]> {
  const { docs } = await payload.find({
    collection: "membership-plans",
    where: { tenant: { equals: tenantId } },
    sort: ["position", "id"],
    depth: 0,
    limit: MAX_PLANS,
    overrideAccess: false,
  });
  return docs.map(({ id, name, description, amountCents, durationMonths }) => ({
    id,
    name,
    description: description ?? null,
    amountCents,
    durationMonths,
  }));
}

export type OwnMembership = {
  readonly id: number;
  /** As of now: an active one whose last day has passed is `expired`, even before the worker says so. */
  readonly status: MembershipStatus;
  readonly planName: string;
  readonly amountCents: number;
  readonly toRefund: boolean;
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
  /** Null until the worker has issued it, and for a membership that was never paid. */
  readonly receipt: { readonly id: number; readonly number: string } | null;
};

export type MembershipOverview = {
  /** End of the active memberships, renewal included. Null for somebody who is not a member. */
  readonly memberUntil: Date | null;
  /** Whether a payment may be started now. */
  readonly canJoin: boolean;
  readonly pending: {
    readonly planId: number | null;
    readonly payerName: string | null;
    /** The payment was made and takes several days: nothing to do but wait. */
    readonly processing: boolean;
  } | null;
  /** Latest first. */
  readonly memberships: readonly OwnMembership[];
};

const MAX_OWN_MEMBERSHIPS = 50;

/** The person's own memberships on this site. */
export async function findMembershipOverview(
  payload: Payload,
  tenantId: number,
  user: TypedUser,
  now: Date = new Date(),
): Promise<MembershipOverview> {
  const { docs } = await payload.find({
    collection: "memberships",
    // Managers may read everybody's: this is about their own.
    where: { and: [{ tenant: { equals: tenantId } }, { member: { equals: user.id } }] },
    sort: "-id",
    limit: MAX_OWN_MEMBERSHIPS,
    depth: 0,
    user,
    overrideAccess: false,
  });
  const receipts = await findReceiptsByOrder(
    payload,
    tenantId,
    docs.map(({ orderReference }) => orderReference),
  );
  const memberships = docs.map((doc): OwnMembership => {
    const endsAt = typeof doc.endsAt === "string" ? new Date(doc.endsAt) : null;
    const over = doc.status === "active" && endsAt !== null && endsAt <= now;
    return {
      id: doc.id,
      status: over ? "expired" : doc.status,
      planName: doc.planName,
      amountCents: doc.amountCents,
      toRefund: doc.toRefund === true,
      startsAt: typeof doc.startsAt === "string" ? new Date(doc.startsAt) : null,
      endsAt,
      receipt: receipts.get(doc.orderReference) ?? null,
    };
  });
  const ends = memberships.flatMap(({ status, endsAt }) =>
    status === "active" && endsAt !== null ? [endsAt.getTime()] : [],
  );
  const memberUntil = ends.length === 0 ? null : new Date(Math.max(...ends));

  const waiting = docs.find(({ status }) => status === "pending_payment");
  // As the system: people may not read orders. This one is theirs, through their own membership.
  const order =
    waiting === undefined ? null : await findOrder(payload, tenantId, waiting.orderReference);
  const processing = order?.status === "processing";
  return {
    memberUntil,
    canJoin: !processing && (memberUntil === null || canRenew(memberUntil, now)),
    pending:
      waiting === undefined
        ? null
        : { planId: idOf(waiting.plan), payerName: order?.customerName ?? null, processing },
    memberships,
  };
}

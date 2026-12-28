import { sql } from "@payloadcms/db-postgres";
import type { PayloadRequest } from "payload";

import type { Membership } from "../../../payload-types";
import { transactionSql } from "../../commerce/server";
import { canMove, type MembershipStatus } from "../definitions";

/**
 * One rule keeps memberships correct under concurrency: whatever changes a person's memberships first takes that person's
 * lock, in the same transaction, then reads them. Two payments of one person are two orders, so the order's lock alone
 * would let both activate. Where both are needed, the order's lock comes first (commerce's payment job): never lock an
 * order while holding a person's lock, or two jobs could wait for each other forever.
 *
 * An advisory lock (a number, not a row): it also protects somebody without any membership yet, and never holds up a
 * login or anything else that touches their account. PostgreSQL frees it when the transaction ends.
 */
const LOCK_NAMESPACE = 55_001;

export const idOf = (relation: number | { id: number } | null | undefined): number | null =>
  typeof relation === "object" && relation !== null ? relation.id : (relation ?? null);

/** `null`: memberships whose account was deleted, all under one lock. */
export async function lockMember(req: PayloadRequest, memberId: number | null): Promise<void> {
  await transactionSql(
    req,
    sql`SELECT pg_advisory_xact_lock(${LOCK_NAMESPACE}::int, ${memberId ?? 0}::int)`,
  );
}

/** The person's memberships in the given states, oldest first. */
export async function findMemberships(
  req: PayloadRequest,
  tenantId: number,
  memberId: number | null,
  statuses: readonly MembershipStatus[],
): Promise<Membership[]> {
  const { docs } = await req.payload.find({
    collection: "memberships",
    where: {
      and: [
        { tenant: { equals: tenantId } },
        memberId === null ? { member: { exists: false } } : { member: { equals: memberId } },
        { status: { in: [...statuses] } },
      ],
    },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });
  return docs;
}

/** The only way a membership changes state. */
export async function moveMembership(
  req: PayloadRequest,
  membership: Membership,
  to: MembershipStatus,
  data: Partial<Pick<Membership, "startsAt" | "endsAt" | "paidAt">> = {},
): Promise<void> {
  if (!canMove(membership.status, to)) {
    throw new Error(`membership ${membership.id} cannot go from ${membership.status} to ${to}`);
  }
  await req.payload.update({
    collection: "memberships",
    id: membership.id,
    data: { ...data, status: to },
    depth: 0,
    overrideAccess: true,
    req,
  });
}

/** Ends the memberships whose last day has passed. Returns the ones still active, and how many ended. */
export async function settleMemberships(
  req: PayloadRequest,
  tenantId: number,
  memberId: number | null,
  now: Date,
): Promise<{ active: { id: number; endsAt: Date }[]; ended: number }> {
  const active: { id: number; endsAt: Date }[] = [];
  let ended = 0;
  for (const membership of await findMemberships(req, tenantId, memberId, ["active"])) {
    if (typeof membership.endsAt !== "string") {
      throw new Error(`membership ${membership.id} is active without an end`);
    }
    const endsAt = new Date(membership.endsAt);
    if (endsAt <= now) {
      await moveMembership(req, membership, "expired");
      ended += 1;
    } else {
      active.push({ id: membership.id, endsAt });
    }
  }
  return { active, ended };
}

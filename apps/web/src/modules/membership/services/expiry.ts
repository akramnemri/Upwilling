import type { Payload } from "payload";

import { inTransaction } from "../../commerce/server";
import { idOf, lockMember, settleMemberships } from "./member-lock";

/**
 * Worker, daily: marks as ended the memberships whose last day has passed. Nothing depends on it running on time:
 * pages and services compare the date themselves; it keeps the managers' list true. One transaction per person, so a
 * failure on one does not hold back the others. Returns how many ended.
 */
export async function expireMemberships(payload: Payload, now: Date = new Date()): Promise<number> {
  const { docs } = await payload.find({
    collection: "memberships",
    where: {
      and: [{ status: { equals: "active" } }, { endsAt: { less_than_equal: now.toISOString() } }],
    },
    select: { member: true, tenant: true },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  const people = new Map<string, { tenantId: number; memberId: number | null }>();
  for (const doc of docs) {
    const tenantId = idOf(doc.tenant);
    const memberId = idOf(doc.member);
    if (tenantId !== null) {
      people.set(`${tenantId}:${memberId ?? ""}`, { tenantId, memberId });
    }
  }
  let ended = 0;
  const failures: unknown[] = [];
  for (const { tenantId, memberId } of people.values()) {
    try {
      ended += await inTransaction(payload, async (req) => {
        await lockMember(req, memberId);
        return (await settleMemberships(req, tenantId, memberId, now)).ended;
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `${failures.length} memberships could not be ended`, {
      cause: failures[0],
    });
  }
  return ended;
}

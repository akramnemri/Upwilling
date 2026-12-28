import type { PayloadRequest } from "payload";

import { siteIdOf } from "../../core/payload";
import { MEMBERSHIP_SITE } from "../definitions";

/**
 * Whether this account is a member of the association now (Task 7.2). For the academy, another data controller: it gets a yes or
 * a no, nothing else, and may ask only when the person themselves claimed to be a member. System read: the caller has checked
 * who is logged in. An active membership whose last day has passed does not count, even before the worker ends it.
 */
export async function isActiveMember(
  req: PayloadRequest,
  userId: number,
  now: Date = new Date(),
): Promise<boolean> {
  const { totalDocs } = await req.payload.count({
    collection: "memberships",
    where: {
      and: [
        { tenant: { equals: await siteIdOf(req, MEMBERSHIP_SITE) } },
        { member: { equals: userId } },
        { status: { equals: "active" } },
        { endsAt: { greater_than: now.toISOString() } },
      ],
    },
    overrideAccess: true,
    req,
  });
  return totalDocs > 0;
}

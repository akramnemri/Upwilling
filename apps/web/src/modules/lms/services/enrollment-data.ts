import type { Payload, Where } from "payload";

import type { Enrollment } from "../../../payload-types";
import { inTransaction } from "../../commerce/server";
import { MAX_ERASED_PER_RUN, RETENTION_MONTHS } from "../../core/retention";
import { addDays, addMonths, UNUSED_RETENTION_DAYS } from "../enrollments/definitions";
import { lockEnrollment } from "./enrollment-lock";

/** Housekeeping and personal data of the enrollments (Task 8.2, 02_CODING_STANDARDS.md §8). System operations. */

async function find(payload: Payload, where: Where): Promise<Enrollment[]> {
  const { docs } = await payload.find({
    collection: "enrollments",
    where,
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs;
}

/** Without an account: never opened, or the account was deleted since. */
const NO_ACCOUNT: Where = { learner: { exists: false } };
const OVER: Where = { status: { in: ["ended", "withdrawn"] } };

/**
 * Worker, daily: shows as « Terminé » the accesses whose end has passed. Only the list in the admin waits for it, the access itself
 * stopped on time (course-access.ts). Returns how many.
 */
export async function closeEndedEnrollments(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const overdue = await find(payload, {
    or: [
      {
        and: [
          { status: { in: ["invited", "active"] } },
          { endsAt: { less_than_equal: now.toISOString() } },
        ],
      },
      { and: [{ status: { equals: "active" } }, NO_ACCOUNT] },
    ],
  });
  let closed = 0;
  for (const { id } of overdue) {
    closed += await inTransaction(payload, async (req) => {
      const current = await lockEnrollment(req, id);
      if (current?.status !== "invited" && current?.status !== "active") {
        return 0;
      }
      const { status } = await payload.update({
        collection: "enrollments",
        id,
        data: {}, // the state follows from the facts (enrollments/hooks.ts)
        depth: 0,
        overrideAccess: true,
        req,
      });
      return status === "ended" ? 1 : 0;
    });
  }
  return closed;
}

/** One statement, so an access opened meanwhile is left alone. */
async function erase(payload: Payload, where: Where): Promise<number> {
  const { docs } = await payload.delete({
    collection: "enrollments",
    where: { and: [NO_ACCOUNT, where] },
    depth: 0,
    overrideAccess: true,
  });
  return docs.length;
}

/** Worker, daily: erases the addresses of people who never opened their access, or deleted their account. Returns how many. */
export const eraseUnusedEnrollments = (payload: Payload, now: Date = new Date()): Promise<number> =>
  erase(payload, {
    and: [OVER, { updatedAt: { less_than: addDays(now, -UNUSED_RETENTION_DAYS).toISOString() } }],
  });

/**
 * Worker, daily: erases the invitations without an end that nobody opened and nobody touched for a year. Their link stopped working
 * long ago; an invitation with an end goes after it (`eraseUnusedEnrollments`). Returns how many.
 */
export async function eraseForgottenInvitations(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const forgotten: Where = {
    and: [
      { status: { equals: "invited" } },
      { endsAt: { exists: false } },
      {
        updatedAt: {
          less_than: addMonths(now, -RETENTION_MONTHS.forgottenInvitations).toISOString(),
        },
      },
      {
        or: [
          { linkExpiresAt: { exists: false } },
          { linkExpiresAt: { less_than: now.toISOString() } },
        ],
      },
    ],
  };
  const { docs } = await payload.find({
    collection: "enrollments",
    where: forgotten,
    select: {},
    sort: "id",
    depth: 0,
    limit: MAX_ERASED_PER_RUN,
    overrideAccess: true,
  });
  // The conditions again: a manager may have sent a new link meanwhile.
  return docs.length === 0
    ? 0
    : erase(payload, { and: [{ id: { in: docs.map(({ id }) => id) } }, forgotten] });
}

type Person = { userId: number | null; email: string };

const about = (tenantId: number, { userId, email }: Person): Where => ({
  and: [
    { tenant: { equals: tenantId } },
    {
      or: [
        { email: { equals: email.trim().toLowerCase() } },
        ...(userId === null ? [] : [{ learner: { equals: userId } }]),
      ],
    },
  ],
});

/** Data access request. For a future super admin screen, which must check its user first. */
export const exportEnrollments = (
  payload: Payload,
  tenantId: number,
  person: Person,
): Promise<Enrollment[]> => find(payload, about(tenantId, person));

/** Erases what the person never opened, and says how many were kept: a course followed belongs to the training file. */
export async function anonymizeEnrollments(
  payload: Payload,
  tenantId: number,
  person: Person,
): Promise<{ erased: number; kept: number }> {
  const all = await exportEnrollments(payload, tenantId, person);
  const erased = await erase(payload, about(tenantId, person));
  return { erased, kept: all.length - erased };
}

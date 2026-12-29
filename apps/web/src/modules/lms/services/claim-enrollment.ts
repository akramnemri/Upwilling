import { sql } from "@payloadcms/db-postgres";
import type { Payload, PayloadRequest, TypedUser } from "payload";

import type { Enrollment } from "../../../payload-types";
import { inTransaction, transactionSql } from "../../commerce/server";
import { hashToken } from "../enrollments/token";
import { onlineCoursesOpen } from "./course-access";
import { lockEnrollment } from "./enrollment-lock";

export type ClaimResult =
  | { ok: true; course: string; startsAt: Date; endsAt: Date | null }
  | {
      ok: false;
      reason:
        /** The academy closed its online courses. */
        | "closed"
        /** Unknown, replaced, already used, or withdrawn: one answer, which tells nothing about the link. */
        | "invalid"
        /** The link, or the access itself, is past its date. */
        | "expired"
        /** The account does not use the address the link was sent to, or never confirmed it. */
        | "otherAddress"
        /** The account follows this course already. The link is not used up. */
        | "alreadyFollowing";
    };

/** One at a time for each account, so that two links cannot open the same course twice. Read again under the lock. */
async function lockAccount(req: PayloadRequest, id: number) {
  await transactionSql(req, sql`SELECT "id" FROM "users" WHERE "id" = ${id} FOR NO KEY UPDATE`);
  return req.payload.findByID({
    collection: "users",
    id,
    depth: 0,
    disableErrors: true,
    overrideAccess: true, // the person's own account
    showHiddenFields: true, // `_verified`
    req,
  });
}

/** False when another access of this account to this course is still running; one that is over is closed on the way. */
async function makeRoom(
  req: PayloadRequest,
  { course }: Enrollment,
  learner: number,
  now: Date,
): Promise<boolean> {
  const { docs } = await req.payload.find({
    collection: "enrollments",
    where: {
      and: [
        { learner: { equals: learner } },
        { course: { equals: course } },
        { status: { equals: "active" } },
      ],
    },
    depth: 0,
    limit: 1, // at most one, by the unique index
    overrideAccess: true,
    req,
  });
  const running = docs[0] === undefined ? null : await lockEnrollment(req, docs[0].id);
  if (running?.status !== "active") {
    return true;
  }
  if (!running.endsAt || new Date(running.endsAt) > now) {
    return false;
  }
  await req.payload.update({
    collection: "enrollments",
    id: running.id,
    data: {}, // the state follows from its dates (enrollments/hooks.ts)
    depth: 0,
    overrideAccess: true,
    req,
  });
  return true;
}

/**
 * Opens the access behind a personal link, for the logged-in account (Task 8.2). Runs as the system: the link, sent to one
 * address, and an account with that same confirmed address are the proof. A forwarded link opens nothing for anybody else.
 */
export async function claimEnrollment(
  payload: Payload,
  user: Pick<TypedUser, "id">,
  token: string,
  now: Date = new Date(),
): Promise<ClaimResult> {
  const tokenHash = hashToken(token);
  return inTransaction(payload, async (req): Promise<ClaimResult> => {
    if (!(await onlineCoursesOpen(req))) {
      return { ok: false, reason: "closed" };
    }
    if (tokenHash === null) {
      return { ok: false, reason: "invalid" };
    }
    const account = await lockAccount(req, user.id);
    const find = () =>
      payload.find({
        collection: "enrollments",
        where: { and: [{ tokenHash: { equals: tokenHash } }, { status: { equals: "invited" } }] },
        depth: 0,
        limit: 1,
        overrideAccess: true,
        req,
      });
    const id = (await find()).docs[0]?.id;
    if (id === undefined || account === null) {
      return { ok: false, reason: "invalid" };
    }
    await lockEnrollment(req, id);
    // Again, now that nobody else can change it: it may have been used, withdrawn or replaced.
    const enrollment = (await find()).docs[0];
    if (enrollment === undefined) {
      return { ok: false, reason: "invalid" };
    }
    if (account._verified !== true || account.email.toLowerCase() !== enrollment.email) {
      return { ok: false, reason: "otherAddress" };
    }
    const endsAt = enrollment.endsAt ? new Date(enrollment.endsAt) : null;
    const isOver = (date: Date | null) => date !== null && date <= now;
    if (!enrollment.linkExpiresAt || isOver(new Date(enrollment.linkExpiresAt)) || isOver(endsAt)) {
      return { ok: false, reason: "expired" };
    }
    if (!(await makeRoom(req, enrollment, account.id, now))) {
      return { ok: false, reason: "alreadyFollowing" };
    }
    const claimed = await payload.update({
      collection: "enrollments",
      id: enrollment.id,
      data: {
        learner: account.id,
        claimedAt: now.toISOString(),
        tokenHash: null,
        linkExpiresAt: null,
      },
      depth: 1, // the course's title
      overrideAccess: true,
      req,
    });
    return {
      ok: true,
      course: typeof claimed.course === "object" ? claimed.course.title : "",
      startsAt: new Date(claimed.startsAt ?? now),
      endsAt,
    };
  });
}

import type { CollectionAfterChangeHook } from "payload";

import { getLogger } from "../../../lib/logger";
import type { CompanyOrder } from "../../../payload-types";
import { findConfirmedAttendance, type ConfirmedSeatsHandler } from "../../catalog/payload";
import { PUBLISHED } from "../../core";
import { addMonths, ORDER_ACCESS_MONTHS } from "../enrollments/definitions";
import { onlineCoursesOpen } from "./course-access";
import { lockEnrollment } from "./enrollment-lock";

/**
 * A company paid (Task 8.2): each participant is invited to the online courses of the training, if it has any. Called once by
 * the catalogue, in the payment's transaction; nothing is made twice if that ever changes, thanks to the check and to a unique
 * index. Nothing at all while the courses are closed: the order sells seats, and a manager can still add people later.
 */
export const inviteParticipants: ConfirmedSeatsHandler = async (
  req,
  { companyOrderId, tenantId },
) => {
  const log = getLogger().child({ operation: "lms.inviteParticipants", companyOrderId });
  if (!(await onlineCoursesOpen(req))) {
    log.info("online courses closed: nobody invited");
    return;
  }
  const attendance = await findConfirmedAttendance(req, companyOrderId);
  const existing = await req.payload.count({
    collection: "enrollments",
    where: { companyOrder: { equals: companyOrderId } },
    overrideAccess: true,
    req,
  });
  const endsAt =
    attendance === null ? null : addMonths(attendance.sessionEndsAt, ORDER_ACCESS_MONTHS);
  if (attendance === null || endsAt === null || endsAt <= new Date() || existing.totalDocs > 0) {
    return;
  }
  const courses = await req.payload.find({
    collection: "courses",
    where: { and: [{ training: { equals: attendance.trainingId } }, PUBLISHED] },
    select: {},
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true, // runs as the system
    req,
  });
  const emails = [...new Set(attendance.emails.map((email) => email.trim().toLowerCase()))];
  for (const course of courses.docs) {
    for (const email of emails) {
      await req.payload.create({
        collection: "enrollments",
        data: {
          email,
          course: course.id,
          status: "invited",
          origin: "order",
          companyOrder: companyOrderId,
          endsAt: endsAt.toISOString(),
          tenant: tenantId,
        },
        depth: 0,
        overrideAccess: true,
        req,
      });
    }
  }
  log.info({ courses: courses.docs.length, people: emails.length }, "participants invited");
};

/**
 * On the company orders (payload.config.ts): when a paid order is undone, « à rembourser », what it gave stops with it, opened or
 * not, in the same transaction. Whoever cancelled the session may not write enrollments: this runs as the system.
 */
export const withdrawWithOrder: CollectionAfterChangeHook<CompanyOrder> = async ({
  doc,
  operation,
  previousDoc,
  req,
}) => {
  if (operation !== "update" || previousDoc.status !== "confirmed" || doc.status === "confirmed") {
    return doc;
  }
  const { docs } = await req.payload.find({
    collection: "enrollments",
    where: {
      and: [{ companyOrder: { equals: doc.id } }, { status: { not_equals: "withdrawn" } }],
    },
    select: {},
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });
  for (const { id } of docs) {
    // Waits for somebody opening it right now, then takes it back all the same.
    await lockEnrollment(req, id);
    await req.payload.update({
      collection: "enrollments",
      id,
      data: { status: "withdrawn" },
      depth: 0,
      overrideAccess: true,
      req,
    });
  }
  return doc;
};

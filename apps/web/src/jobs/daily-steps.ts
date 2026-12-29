import type { Payload } from "payload";

// Imported directly: core/payload loads every collection, and the worker loads Payload only after checking env.
import { deleteOldJobs } from "../modules/core/collections/payload-jobs";
import { deleteOldPageCounters } from "../modules/analytics/services/page-counters";
import { deleteOldEvents } from "../modules/analytics/services/retention";
import { eraseUnconfirmedAccounts } from "../modules/core/accounts/unconfirmed-accounts";
import { deleteExpiredRateLimits } from "../modules/core/rate-limit";
import { queueMissingCompanyInvoices } from "../modules/catalog/services/company-invoices";
import { eraseUnpaidCompanyOrders } from "../modules/catalog/services/company-order-data";
import { remindAwaitedTransfers } from "../modules/catalog/services/company-transfers";
import { detachOldReservations } from "../modules/catalog/services/old-reservations";
import { deleteOldSubmissions } from "../modules/forms/services/retention";
import {
  closeEndedEnrollments,
  eraseForgottenInvitations,
  eraseUnusedEnrollments,
} from "../modules/lms/services/enrollment-data";
import { exportPublishedCourses } from "../modules/lms/services/export-courses";
import { deleteOldLearningSteps } from "../modules/lms/services/learning-events";
import { eraseOldLessonProgress } from "../modules/lms/services/lesson-progress";
import { expireMemberships } from "../modules/membership/services/expiry";
import { eraseUnpaidDonors } from "../modules/membership/services/unpaid-donors";
import { eraseUnpaidMembers } from "../modules/membership/services/unpaid-members";
import { queueMissingReceipts } from "../modules/membership/services/receipts";
import type { MaintenanceStep } from "./maintenance";

/**
 * What the worker does once a day, in this order. Every step that erases personal data is in docs/analytics/retention.md, with its
 * period (core/retention.ts): a new table that holds some needs its line there, and its step here.
 */
export const DAILY_STEPS: readonly MaintenanceStep<Payload>[] = [
  { name: "rate-limits", run: deleteExpiredRateLimits },
  { name: "old-jobs", run: deleteOldJobs },
  { name: "old-form-submissions", run: deleteOldSubmissions },
  { name: "old-analytics-events", run: deleteOldEvents },
  { name: "old-page-counters", run: deleteOldPageCounters },
  { name: "ended-memberships", run: expireMemberships },
  { name: "unconfirmed-accounts", run: eraseUnconfirmedAccounts },
  { name: "unpaid-donors", run: eraseUnpaidDonors },
  { name: "awaited-transfers", run: remindAwaitedTransfers },
  { name: "unpaid-company-orders", run: eraseUnpaidCompanyOrders },
  { name: "ended-enrollments", run: closeEndedEnrollments },
  { name: "unused-enrollments", run: eraseUnusedEnrollments },
  { name: "forgotten-invitations", run: eraseForgottenInvitations },
  { name: "old-lesson-progress", run: eraseOldLessonProgress },
  { name: "old-learning-steps", run: deleteOldLearningSteps },
  { name: "missing-receipts", run: queueMissingReceipts },
  { name: "missing-company-invoices", run: queueMissingCompanyInvoices },
  { name: "course-export", run: (payload) => exportPublishedCourses(payload) },
];

/**
 * Written and tested, but NOT run: what they erase cannot be brought back, and nobody has decided the period yet (questions 1 and 2
 * of docs/analytics/retention.md). Once the PO has, check the period in core/retention.ts and move the line to DAILY_STEPS.
 */
export const WAITING_STEPS: readonly MaintenanceStep<Payload>[] = [
  { name: "unpaid-members", run: eraseUnpaidMembers },
  { name: "old-reservations", run: detachOldReservations },
];

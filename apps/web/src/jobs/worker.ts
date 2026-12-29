import type { EventEmitter } from "node:events";

import { installConsoleScrubbing } from "../lib/console-scrubbing";
import { WORKER_HEARTBEAT_INTERVAL_MS, writeWorkerHeartbeat } from "../lib/container-health";
import { EnvValidationError, getEnv } from "../lib/env";
import { normalizeError } from "../lib/errors";
import { getLogger, type Logger } from "../lib/logger";
// Imported directly: core/payload loads every collection, and the worker loads Payload only after checking env.
import { deleteOldJobs } from "../modules/core/collections/payload-jobs";
import { deleteOldPageCounters } from "../modules/analytics/services/page-counters";
import { deleteOldEvents } from "../modules/analytics/services/retention";
import { deleteExpiredRateLimits } from "../modules/core/rate-limit";
import { queueMissingCompanyInvoices } from "../modules/catalog/services/company-invoices";
import { eraseUnpaidCompanyOrders } from "../modules/catalog/services/company-order-data";
import { remindAwaitedTransfers } from "../modules/catalog/services/company-transfers";
import { expireOverdueReservations } from "../modules/catalog/services/seats";
import { deleteOldSubmissions } from "../modules/forms/services/retention";
import {
  closeEndedEnrollments,
  eraseUnusedEnrollments,
} from "../modules/lms/services/enrollment-data";
import { exportPublishedCourses } from "../modules/lms/services/export-courses";
import { eraseOldLessonProgress } from "../modules/lms/services/lesson-progress";
import { expireMemberships } from "../modules/membership/services/expiry";
import { eraseUnpaidDonors } from "../modules/membership/services/unpaid-donors";
import { queueMissingReceipts } from "../modules/membership/services/receipts";
import { createMaintenance } from "./maintenance";
import { createJobRunner, WORKER_QUEUES } from "./run-jobs";
import { runWorkerLoop } from "./worker-loop";

/**
 * Worker container entry point (`APP_ROLE=worker`, 01_ARCHITECTURE.md §5.3, ADR-007), bundled with Payload
 * into `dist/worker.mjs` (scripts/bundle-entries.mjs). It never serves HTTP.
 *
 * Every 10 seconds: write the heartbeat (Docker healthcheck), then run the jobs that are due, payments first
 * (run-jobs.ts). The next pass starts at once when this one was full. A job in progress always finishes before a
 * SIGTERM stops the loop; a clean stop exits with code 0.
 */
const OPERATION = "worker.loop";
/** Housekeeping (Tasks 3.4d, 3.5a): once a day is plenty for hour-long windows and a 90-day retention. */
const MAINTENANCE_EVERY_MS = 24 * 60 * 60 * 1000;
/** Seats kept past their payment deadline go to the waitlist (Task 6.2): late by a minute at most. */
const EXPIRY_EVERY_MS = 60 * 1000;

/**
 * Payload, started on first use rather than at import: the environment is validated first (a clear message
 * instead of a stack trace), and a database that is not up yet only delays jobs instead of crashing.
 */
function createPayloadLoader(logger: Logger) {
  const watchedPools = new WeakSet<object>();
  return async function loadPayload() {
    const [{ getPayload }, { default: config }] = await Promise.all([
      import("payload"),
      import("../payload.config"),
    ]);
    const payload = await getPayload({ config });
    // When PostgreSQL restarts or ends idle connections, the pg pool emits "error" on itself. Payload listens
    // on no pool, and an unheard "error" event ends a Node process. The pool drops the dead connection by
    // itself and opens a new one on the next query; while the database is down, the runner logs the outage.
    const pool = (payload.db as { pool?: EventEmitter }).pool;
    if (pool && !watchedPools.has(pool)) {
      watchedPools.add(pool);
      pool.on("error", (error: unknown) => {
        logger.warn({ err: normalizeError(error) }, "jobs: a database connection was closed");
      });
    }
    return payload;
  };
}

function validateEnvOrExit(): void {
  try {
    getEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      // Same behaviour as the web server (instrumentation.node.ts): the logger needs a valid environment.
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

async function main(): Promise<void> {
  installConsoleScrubbing();
  validateEnvOrExit();
  const logger = getLogger().child({ operation: OPERATION });

  // When the database is unreachable, Payload rejects an internal "initializing" promise that nobody awaits,
  // besides the error its start throws (which the job runner catches). Node's default would end the process on
  // that rejection; the worker logs it instead and retries on the next pass, as Next.js does for web and cms.
  // Payload rejects that promise with no reason (`rejectInitializing()` in @payloadcms/db-postgres 3.94.2) and
  // the runner already logs the outage once, so that case is debug only; any other rejection is an error.
  process.on("unhandledRejection", (reason) => {
    if (reason === undefined) {
      logger.debug("worker: Payload's start was rejected (database unavailable)");
      return;
    }
    logger.error({ err: normalizeError(reason) }, "worker: unhandled promise rejection");
  });

  const controller = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    // `once`: a second signal falls back to Node's default and kills the process immediately.
    process.once(signal, () => {
      logger.info({ signal }, "worker stopping");
      controller.abort();
    });
  }

  const loadPayload = createPayloadLoader(logger);
  const runDueJobs = createJobRunner({ loadPayload, logger, queues: WORKER_QUEUES });
  const runMaintenanceIfDue = createMaintenance({
    loadPayload,
    logger,
    steps: [
      { name: "rate-limits", run: deleteExpiredRateLimits },
      { name: "old-jobs", run: deleteOldJobs },
      { name: "old-form-submissions", run: deleteOldSubmissions },
      { name: "old-analytics-events", run: deleteOldEvents },
      { name: "old-page-counters", run: deleteOldPageCounters },
      { name: "ended-memberships", run: expireMemberships },
      { name: "unpaid-donors", run: eraseUnpaidDonors },
      { name: "awaited-transfers", run: remindAwaitedTransfers },
      { name: "unpaid-company-orders", run: eraseUnpaidCompanyOrders },
      { name: "ended-enrollments", run: closeEndedEnrollments },
      { name: "unused-enrollments", run: eraseUnusedEnrollments },
      { name: "old-lesson-progress", run: eraseOldLessonProgress },
      { name: "missing-receipts", run: queueMissingReceipts },
      { name: "missing-company-invoices", run: queueMissingCompanyInvoices },
      { name: "course-export", run: (payload) => exportPublishedCourses(payload) },
    ],
    everyMs: MAINTENANCE_EVERY_MS,
  });
  const expireReservationsIfDue = createMaintenance({
    loadPayload,
    logger,
    steps: [{ name: "overdue-reservations", run: expireOverdueReservations }],
    everyMs: EXPIRY_EVERY_MS,
  });
  logger.info({ intervalMs: WORKER_HEARTBEAT_INTERVAL_MS }, "worker started");
  await runWorkerLoop({
    signal: controller.signal,
    intervalMs: WORKER_HEARTBEAT_INTERVAL_MS,
    runIteration: async () => {
      await writeWorkerHeartbeat();
      logger.debug("worker heartbeat");
      // Before the jobs: the emails it queues leave in the same pass.
      await expireReservationsIfDue();
      const workLeft = await runDueJobs();
      await runMaintenanceIfDue();
      return workLeft;
    },
  });
  logger.info("worker stopped");
  // Payload keeps timers (and the database pool) alive; its own CLI ends with process.exit as well.
  process.exit(0);
}

main().catch((error: unknown) => {
  getLogger().fatal({ operation: OPERATION, err: normalizeError(error) }, "worker crashed");
  // Non-zero exit: Docker's restart policy brings the worker back.
  process.exitCode = 1;
});

import type { Logger } from "../lib/logger";

import { normalizeError } from "../lib/errors";
// Imported directly: the module's entry points load Payload, and the worker checks its environment first.
import { PAYMENTS_QUEUE } from "../modules/commerce/jobs/queue";

/** The part of Payload the runner uses: run the due jobs of one queue. */
type RunResult = { jobStatus?: Record<string, unknown>; remainingJobsFromQueried: number };
export type JobsRunner = {
  // Payload 3.94 declares a nested promise here; `await` unwraps both.
  jobs: {
    run: (args: { queue: string; limit: number }) => Promise<RunResult | Promise<RunResult>>;
  };
};

export interface WorkerQueue {
  name: string;
  /** Jobs per pass: small, so a pass stays well under the heartbeat's 60 s limit even with slow SMTP. */
  limit: number;
}

/**
 * Every queue the worker runs, in order, at each pass: payments first (ADR-007, update 2026-12-28). A job queued
 * under a name missing here would never run. `default` is Payload's name for jobs queued without one: emails, page
 * refreshes, and the payment events stored before payments had their own queue.
 */
export const WORKER_QUEUES: readonly WorkerQueue[] = [
  { name: PAYMENTS_QUEUE, limit: 5 },
  { name: "default", limit: 5 },
];

export interface JobRunnerOptions {
  /** Starts Payload, or returns the running instance (Payload caches it and retries after a failure). */
  loadPayload: () => Promise<JobsRunner>;
  logger: Logger;
  queues: readonly WorkerQueue[];
}

/**
 * One pass of the worker (ADR-007, Task 3.4a): run the jobs that are due. Never throws: a database or Payload
 * that is not ready yet (cold start, maintenance) is logged and retried on the next pass, so the worker keeps
 * its heartbeat and jobs simply wait in the queue. A job's own failure is recorded on the job by Payload and
 * retried according to its task's policy.
 *
 * Answers whether a queue filled its limit, so more jobs may be due and the next pass should not wait. A job that
 * failed does not count as due again: Payload gives it a later `waitUntil` and leaves it out until then.
 */
export function createJobRunner({ loadPayload, logger, queues }: JobRunnerOptions) {
  let unavailable = false;
  return async function runDueJobs(): Promise<boolean> {
    let more = false;
    try {
      const payload = await loadPayload();
      for (const { name, limit } of queues) {
        const result = await payload.jobs.run({ queue: name, limit });
        const ran = Object.keys(result.jobStatus ?? {}).length;
        if (ran > 0) {
          logger.info(
            { queue: name, ran, remaining: result.remainingJobsFromQueried },
            "jobs: pass done",
          );
        }
        more ||= ran >= limit;
      }
      // Only a pass that reached the database ends an outage: Payload stays loaded while the database is down.
      if (unavailable) {
        logger.info("jobs: Payload available again");
        unavailable = false;
      }
      return more;
    } catch (error) {
      // Logged once per outage, not every 10 seconds.
      if (!unavailable) {
        logger.warn(
          { err: normalizeError(error) },
          "jobs: skipped, Payload or the database is unavailable",
        );
        unavailable = true;
      }
      // Nothing to gain by trying again at once.
      return false;
    }
  };
}

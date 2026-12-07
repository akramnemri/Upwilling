import type { Logger } from "../lib/logger";

import { normalizeError } from "../lib/errors";

/** The part of Payload the runner uses: run due jobs of the default queue. */
type RunResult = { jobStatus?: Record<string, unknown>; remainingJobsFromQueried: number };
export type JobsRunner = {
  // Payload 3.94 declares a nested promise here; `await` unwraps both.
  jobs: { run: (args: { limit: number }) => Promise<RunResult | Promise<RunResult>> };
};

export interface JobRunnerOptions {
  /** Starts Payload, or returns the running instance (Payload caches it and retries after a failure). */
  loadPayload: () => Promise<JobsRunner>;
  logger: Logger;
  /** Jobs per pass: small, so a pass stays well under the heartbeat's 60 s limit even with slow SMTP. */
  limit: number;
}

/**
 * One pass of the worker (ADR-007, Task 3.4a): run the jobs that are due. Never throws: a database or Payload
 * that is not ready yet (cold start, maintenance) is logged and retried on the next pass, so the worker keeps
 * its heartbeat and jobs simply wait in the queue. A job's own failure is recorded on the job by Payload and
 * retried according to its task's policy.
 */
export function createJobRunner({ loadPayload, logger, limit }: JobRunnerOptions) {
  let unavailable = false;
  return async function runDueJobs(): Promise<void> {
    try {
      const payload = await loadPayload();
      const result = await payload.jobs.run({ limit });
      // Only a pass that reached the database ends an outage: Payload stays loaded while the database is down.
      if (unavailable) {
        logger.info("jobs: Payload available again");
        unavailable = false;
      }
      const ran = Object.keys(result.jobStatus ?? {}).length;
      if (ran > 0) {
        logger.info({ ran, remaining: result.remainingJobsFromQueried }, "jobs: pass done");
      }
    } catch (error) {
      // Logged once per outage, not every 10 seconds.
      if (!unavailable) {
        logger.warn(
          { err: normalizeError(error) },
          "jobs: skipped, Payload or the database is unavailable",
        );
        unavailable = true;
      }
    }
  };
}

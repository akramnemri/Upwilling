import type { Logger } from "../lib/logger";

import { normalizeError } from "../lib/errors";

export interface MaintenanceOptions<TPayload> {
  loadPayload: () => Promise<TPayload>;
  logger: Logger;
  /** Deletes the rate-limit rows whose window is over (core `deleteExpiredRateLimits`). */
  deleteExpiredRateLimits: (payload: TPayload) => Promise<number>;
  /** How often the cleanup runs: daily. The first worker pass runs it once. */
  everyMs: number;
  now?: () => number;
}

/**
 * Housekeeping of the worker (Task 3.4d): once a day, delete expired rate-limit rows so the table holds only
 * current windows. Never throws: a failure is logged and retried on the next pass, like the job runner.
 */
export function createMaintenance<TPayload>({
  loadPayload,
  logger,
  deleteExpiredRateLimits,
  everyMs,
  now = Date.now,
}: MaintenanceOptions<TPayload>) {
  let lastDone: number | undefined;
  return async function runMaintenanceIfDue(): Promise<void> {
    if (lastDone !== undefined && now() - lastDone < everyMs) {
      return;
    }
    try {
      const deleted = await deleteExpiredRateLimits(await loadPayload());
      lastDone = now();
      logger.info({ deleted }, "maintenance: expired rate limits deleted");
    } catch (error) {
      logger.warn({ err: normalizeError(error) }, "maintenance: skipped, retried on the next pass");
    }
  };
}

import type { Logger } from "../lib/logger";

import { normalizeError } from "../lib/errors";

/** One housekeeping step: deletes what has expired and says how many rows went. */
export interface MaintenanceStep<TPayload> {
  name: string;
  run: (payload: TPayload) => Promise<number>;
}

export interface MaintenanceOptions<TPayload> {
  loadPayload: () => Promise<TPayload>;
  logger: Logger;
  /** Expired rate-limit rows (Task 3.4d), failed jobs (3.5a) and form messages (5.4) past their retention. */
  steps: readonly MaintenanceStep<TPayload>[];
  /** How often the steps run: daily. The first worker pass runs them once. */
  everyMs: number;
  now?: () => number;
}

/**
 * Housekeeping of the worker (Tasks 3.4d, 3.5a): once a day, each step deletes what has expired. Never throws:
 * a failed step is logged and the whole pass is retried on the next loop, like the job runner. Each step only
 * deletes expired rows, so running one twice is harmless.
 */
export function createMaintenance<TPayload>({
  loadPayload,
  logger,
  steps,
  everyMs,
  now = Date.now,
}: MaintenanceOptions<TPayload>) {
  let lastDone: number | undefined;
  return async function runMaintenanceIfDue(): Promise<void> {
    if (lastDone !== undefined && now() - lastDone < everyMs) {
      return;
    }
    let payload: TPayload;
    try {
      payload = await loadPayload();
    } catch (error) {
      logger.warn({ err: normalizeError(error) }, "maintenance: skipped, retried on the next pass");
      return;
    }
    let failed = false;
    for (const step of steps) {
      try {
        const deleted = await step.run(payload);
        logger.info({ step: step.name, deleted }, "maintenance: step done");
      } catch (error) {
        failed = true;
        logger.warn(
          { step: step.name, err: normalizeError(error) },
          "maintenance: step failed, retried on the next pass",
        );
      }
    }
    if (!failed) {
      lastDone = now();
    }
  };
}

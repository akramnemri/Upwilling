import type { Logger } from "../lib/logger";

import { normalizeError } from "../lib/errors";

/** One housekeeping step: handles what has expired (most delete it) and says how many rows that was. */
export interface MaintenanceStep<TPayload> {
  name: string;
  run: (payload: TPayload) => Promise<number>;
}

export interface MaintenanceOptions<TPayload> {
  loadPayload: () => Promise<TPayload>;
  logger: Logger;
  /**
   * Expired rate-limit rows (Task 3.4d); failed jobs (3.5a), form messages (5.4) and analytics events (5.8a) past
   * their retention.
   */
  steps: readonly MaintenanceStep<TPayload>[];
  /** How often the steps run. The first worker pass runs them once. */
  everyMs: number;
  /** How long to wait after a failed step. By default the next pass tries again, seconds later. */
  retryMs?: number;
  now?: () => number;
}

/**
 * Housekeeping of the worker (Tasks 3.4d, 3.5a, 6.2): every `everyMs`, each step handles what has expired. Never throws:
 * a failed step is logged and the whole pass is retried on the next loop (or after `retryMs`), like the job runner. Each step only
 * touches expired rows, so running one twice is harmless.
 */
export function createMaintenance<TPayload>({
  loadPayload,
  logger,
  steps,
  everyMs,
  retryMs = 0,
  now = Date.now,
}: MaintenanceOptions<TPayload>) {
  let lastDone: number | undefined;
  let lastFailed: number | undefined;
  return async function runMaintenanceIfDue(): Promise<void> {
    if (lastDone !== undefined && now() - lastDone < everyMs) {
      return;
    }
    if (lastFailed !== undefined && now() - lastFailed < retryMs) {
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
        const handled = await step.run(payload);
        // A step that runs every minute mostly finds nothing: not worth a line each time.
        logger[handled > 0 ? "info" : "debug"](
          { step: step.name, handled },
          "maintenance: step done",
        );
      } catch (error) {
        failed = true;
        logger.warn(
          { step: step.name, err: normalizeError(error) },
          "maintenance: step failed, retried later",
        );
      }
    }
    lastFailed = failed ? now() : undefined;
    if (!failed) {
      lastDone = now();
    }
  };
}

import { installConsoleScrubbing } from "../lib/console-scrubbing";
import { WORKER_HEARTBEAT_INTERVAL_MS, writeWorkerHeartbeat } from "../lib/container-health";
import { EnvValidationError, getEnv } from "../lib/env";
import { normalizeError } from "../lib/errors";
import { getLogger } from "../lib/logger";
import { createJobRunner, type JobsRunner } from "./run-jobs";
import { runWorkerLoop } from "./worker-loop";

/**
 * Worker container entry point (`APP_ROLE=worker`, 01_ARCHITECTURE.md §5.3, ADR-007), bundled with Payload
 * into `dist/worker.mjs` (scripts/bundle-entries.mjs). It never serves HTTP.
 *
 * Every 10 seconds: write the heartbeat (Docker healthcheck), then run the jobs that are due (Task 3.4a:
 * emails). A job in progress always finishes before a SIGTERM stops the loop; a clean stop exits with code 0.
 */
const OPERATION = "worker.loop";
const JOBS_PER_PASS = 5;

/**
 * Payload, started on first use rather than at import: the environment is validated first (a clear message
 * instead of a stack trace), and a database that is not up yet only delays jobs instead of crashing.
 */
async function loadPayload(): Promise<JobsRunner> {
  const [{ getPayload }, { default: config }] = await Promise.all([
    import("payload"),
    import("../payload.config"),
  ]);
  return getPayload({ config });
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

  const controller = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    // `once`: a second signal falls back to Node's default and kills the process immediately.
    process.once(signal, () => {
      logger.info({ signal }, "worker stopping");
      controller.abort();
    });
  }

  const runDueJobs = createJobRunner({ loadPayload, logger, limit: JOBS_PER_PASS });
  logger.info({ intervalMs: WORKER_HEARTBEAT_INTERVAL_MS }, "worker started");
  await runWorkerLoop({
    signal: controller.signal,
    intervalMs: WORKER_HEARTBEAT_INTERVAL_MS,
    runIteration: async () => {
      await writeWorkerHeartbeat();
      logger.debug("worker heartbeat");
      await runDueJobs();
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

import type { Env } from "./env";
import { normalizeError } from "./errors";
import { getLogger } from "./logger";
import { getPayloadClient } from "./payload-client";

/**
 * Starts Payload in the background when a production server boots, in containers that use the database.
 *
 * Without it the first /api/ready starts Payload, which can take longer than the readiness probe's 3 s limit on
 * a busy machine (the 2026-12-03 recette deploy failed that way). Never awaited by the caller and never throws:
 * a failure is logged, and the next request that needs Payload tries again (Payload does not cache a failed
 * start). Skipped during `next build` and in development, where the server starts Payload on demand.
 */
export function warmUpPayload(
  env: Pick<Env, "DATABASE_URL">,
  load: () => Promise<unknown> = getPayloadClient,
): Promise<void> | undefined {
  if (env.DATABASE_URL === undefined) {
    return undefined;
  }
  if (
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PHASE === "phase-production-build"
  ) {
    return undefined;
  }
  return load().then(
    () => undefined,
    (error: unknown) => {
      getLogger().warn(
        { operation: "startup.payloadWarmUp", err: normalizeError(error) },
        "Payload warm-up failed; it will start on the next request that needs it",
      );
    },
  );
}

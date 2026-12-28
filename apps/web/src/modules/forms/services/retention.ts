import type { Payload } from "payload";

import { SUBMISSION_RETENTION_MONTHS } from "../definitions";

/** Messages received before this moment are past their retention. */
export function retentionLimit(now: Date): Date {
  const limit = new Date(now);
  limit.setUTCMonth(limit.getUTCMonth() - SUBMISSION_RETENTION_MONTHS);
  return limit;
}

/**
 * Deletes the messages past their retention, on every site and whatever their status (worker, daily). System
 * operation: no user is acting, and nothing from a request reaches the query. Returns how many went.
 */
export async function deleteOldSubmissions(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const result = await payload.delete({
    collection: "form-submissions",
    where: { createdAt: { less_than: retentionLimit(now).toISOString() } },
    depth: 0,
    overrideAccess: true,
  });
  if (result.errors.length > 0) {
    // Payload reports per-document failures instead of throwing; the maintenance pass logs and retries.
    throw new Error(`${result.errors.length} old form submissions could not be deleted`);
  }
  return result.docs.length;
}

import type { Payload } from "payload";

import { eventRetentionLimit } from "../definitions";

/**
 * Deletes the events past their retention, on every site (worker, daily). System operation: no user is acting, and
 * nothing from a request reaches the query. Returns how many went.
 */
export async function deleteOldEvents(payload: Payload, now: Date = new Date()): Promise<number> {
  const result = await payload.delete({
    collection: "analytics-events",
    where: { occurredAt: { less_than: eventRetentionLimit(now).toISOString() } },
    depth: 0,
    overrideAccess: true,
  });
  if (result.errors.length > 0) {
    // Payload reports per-document failures instead of throwing; the maintenance pass logs and retries.
    throw new Error(`${result.errors.length} old analytics events could not be deleted`);
  }
  return result.docs.length;
}

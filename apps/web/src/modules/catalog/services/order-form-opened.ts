import { createLocalReq, type Payload } from "payload";

import { errorKinds } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { isObviousBot, recordEvent } from "../../analytics/server";
import { hitRateLimit, RATE_LIMITS } from "../../core/server";
import { CATALOG_SITE } from "../definitions";

/**
 * Counts that a buyer was shown the order form (Task 7.5, ADR-040): once per buyer, session and day, however often the page is
 * reloaded. To know that, the rate limits' table keeps a keyed hash until the day ends; the event itself says nothing about
 * who. Call it only while the site measures, after the answer is sent. Never throws.
 */
export async function countOrderFormOpened(
  payload: Payload,
  opened: { userId: number; sessionId: number; trainingId: number; userAgent: string | null },
  now: Date = new Date(),
): Promise<void> {
  const { userId, sessionId, trainingId, userAgent } = opened;
  if (isObviousBot(userAgent)) {
    return;
  }
  try {
    const subject = `${String(userId)}:${String(sessionId)}`;
    if (!(await hitRateLimit(payload, RATE_LIMITS.orderFormOpened, subject, now)).allowed) {
      return;
    }
    await recordEvent(
      await createLocalReq({}, payload),
      CATALOG_SITE,
      { name: "order_form_opened", properties: { training: trainingId, session: sessionId } },
      now,
    );
  } catch (error) {
    getLogger().warn(
      { operation: "catalog.countOrderFormOpened", errors: errorKinds(error) },
      "opening of the order form not counted",
    );
  }
}

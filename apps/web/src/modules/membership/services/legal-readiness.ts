import type { Payload } from "payload";

import { getEnv, type DeployEnv } from "../../../lib/env";
import { getLogger } from "../../../lib/logger";
import { missingReceiptDetails } from "../../core";

/**
 * Whether a payment may be opened: in production, not before the association's name, address and registration are entered
 * (ADR-030). A payment already made is always recorded. Read from the database: filling them in opens at once.
 */
export async function mayOpenPayments(
  payload: Payload,
  tenantId: number,
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
): Promise<boolean> {
  if (deployEnv !== "production") {
    return true;
  }
  const { docs } = await payload.find({
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    select: { legal: true },
    depth: 0,
    limit: 1,
    // Public values.
    overrideAccess: false,
  });
  const missing = missingReceiptDetails(docs[0]?.legal);
  if (missing.length > 0) {
    getLogger().warn(
      { operation: "association.mayOpenPayments", missing },
      "payments closed, memberships and donations: legal details missing",
    );
  }
  return missing.length === 0;
}

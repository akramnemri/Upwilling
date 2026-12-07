/**
 * Queues one test email (Task 3.4a): `pnpm email:test [site]` from apps/web, site = upwilling (default) or
 * careerboost. The worker sends it to Mailpit (http://localhost:8025). Local only, and the address is a
 * synthetic one: this proves the chain queue → worker → SMTP, nothing else.
 */
import { getPayload } from "payload";

import { getEnv } from "../src/lib/env";
import { TENANT_SLUGS, type TenantSlug } from "../src/modules/core";
import { queueEmail } from "../src/modules/notifications";
import config from "../src/payload.config";

if (getEnv().DEPLOY_ENV !== "local") {
  throw new Error("email:test only runs with DEPLOY_ENV=local.");
}
const site = (process.argv[2] ?? "upwilling") as TenantSlug;
if (!TENANT_SLUGS.includes(site)) {
  throw new Error(`Unknown site '${site}': use ${TENANT_SLUGS.join(" or ")}.`);
}

const payload = await getPayload({ config });
try {
  await queueEmail(payload, { to: "test@example.test", template: "test", site });
  payload.logger.info(`Test email queued for ${site}: the worker sends it to Mailpit.`);
} finally {
  await payload.destroy();
}

import { headers } from "next/headers";

import { getEnv } from "../../lib/env";
import { getLogger } from "../../lib/logger";
import { getPayloadClient } from "../../lib/payload-client";
import {
  TURNSTILE_ACTIONS,
  TURNSTILE_FAILED_MESSAGE,
  TURNSTILE_FIELD,
  TURNSTILE_UNAVAILABLE_MESSAGE,
  turnstileKeys,
  verifyTurnstile,
} from "./anti-bot";
import { clientIp, hitRateLimit, type RateLimitRule, UNKNOWN_CLIENT } from "./rate-limit";
import type { TenantSlug } from "./tenancy/hosts";

/** Checks every public form's server action runs before doing any work (Tasks 3.4d, 3.4e, 5.4). */

/**
 * Asks Cloudflare about the form's Turnstile token (Task 3.4e). Returns the French message to show when refused.
 * A Cloudflare outage refuses too (plan D2): visitors wait rather than letting bots through.
 */
export async function turnstileProblem(
  formData: FormData,
  { form, siteAddress }: { form: keyof typeof TURNSTILE_ACTIONS; siteAddress: string },
): Promise<string | null> {
  const ip = clientIp(await headers());
  const token = formData.get(TURNSTILE_FIELD);
  const result = await verifyTurnstile({
    token: typeof token === "string" ? token : "",
    keys: turnstileKeys(getEnv()),
    action: TURNSTILE_ACTIONS[form],
    hostname: new URL(siteAddress).hostname,
    remoteIp: ip === UNKNOWN_CLIENT ? undefined : ip,
  });
  if (result.ok) {
    return null;
  }
  getLogger().warn(
    { operation: "form.antiBot", form, reason: result.reason, detail: result.detail },
    "form refused by the anti-bot check",
  );
  return result.reason === "unavailable" ? TURNSTILE_UNAVAILABLE_MESSAGE : TURNSTILE_FAILED_MESSAGE;
}

/** Counts this attempt against the visitor's IP; true when over the limit. */
export async function overLimit(rule: RateLimitRule): Promise<boolean> {
  const result = await hitRateLimit(await getPayloadClient(), rule, clientIp(await headers()));
  return !result.allowed;
}

/** Counts this attempt against the whole site, all visitors together; true, with a warning logged, when over the limit. */
export async function overSiteLimit(rule: RateLimitRule, tenant: TenantSlug): Promise<boolean> {
  const result = await hitRateLimit(await getPayloadClient(), rule, tenant);
  if (!result.allowed) {
    getLogger().warn(
      { operation: "form.siteLimit", rule: rule.name, tenant, hits: result.hits },
      "limit of the whole site reached: nobody can use this form until the window ends",
    );
  }
  return !result.allowed;
}

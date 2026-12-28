import Stripe from "stripe";

import {
  getEnv,
  STRIPE_SECRET_KEY_VARIABLES,
  STRIPE_WEBHOOK_SECRET_VARIABLES,
  type Env,
} from "../../../lib/env";
import { AppError } from "../../../lib/errors";
import type { TenantSlug } from "../../core";

type SecretVariables = Partial<
  Pick<
    Env,
    | (typeof STRIPE_SECRET_KEY_VARIABLES)[TenantSlug]
    | (typeof STRIPE_WEBHOOK_SECRET_VARIABLES)[TenantSlug]
  >
>;

export function paymentUnavailable(context: Record<string, unknown>, cause?: unknown): AppError {
  return new AppError(
    "SERVICE_UNAVAILABLE",
    "Paiement momentanément indisponible. Merci de réessayer plus tard.",
    { status: 503, context, cause },
  );
}

/**
 * Stripe for one site: each has its own account (ADR-011). With STRIPE_API_URL the same official client talks to the
 * local simulator instead (ADR-011 update, D1). Two retries are safe: every write carries an idempotency key.
 */
export function stripeFor(
  tenant: TenantSlug,
  env: SecretVariables & Pick<Env, "STRIPE_API_URL"> = getEnv(),
): Stripe {
  const secretKey = env[STRIPE_SECRET_KEY_VARIABLES[tenant]];
  if (secretKey === undefined) {
    throw paymentUnavailable({ tenant, missing: STRIPE_SECRET_KEY_VARIABLES[tenant] });
  }
  return new Stripe(secretKey, {
    timeout: 5_000,
    maxNetworkRetries: 2,
    telemetry: false,
    ...(env.STRIPE_API_URL === undefined ? {} : addressOf(env.STRIPE_API_URL)),
  });
}

function addressOf(origin: string): { host: string; port: number; protocol: "http" | "https" } {
  const url = new URL(origin);
  const protocol = url.protocol === "http:" ? "http" : "https";
  return {
    host: url.hostname,
    port: url.port === "" ? (protocol === "http" ? 80 : 443) : Number(url.port),
    protocol,
  };
}

/** The secret that proves a webhook comes from this site's Stripe account. */
export function webhookSecretFor(tenant: TenantSlug, env: SecretVariables = getEnv()): string {
  const secret = env[STRIPE_WEBHOOK_SECRET_VARIABLES[tenant]];
  if (secret === undefined) {
    throw paymentUnavailable({ tenant, missing: STRIPE_WEBHOOK_SECRET_VARIABLES[tenant] });
  }
  return secret;
}

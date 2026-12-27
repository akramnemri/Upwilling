import Stripe from "stripe";

import { getEnv, type Env } from "../../../lib/env";
import { AppError } from "../../../lib/errors";
import type { TenantSlug } from "../../core";

export type StripeCredentials = { secretKey: string; webhookSecret: string };

type StripeEnv = Pick<
  Env,
  | "STRIPE_SECRET_KEY__UPWILLING"
  | "STRIPE_WEBHOOK_SECRET__UPWILLING"
  | "STRIPE_SECRET_KEY__CAREERBOOST"
  | "STRIPE_WEBHOOK_SECRET__CAREERBOOST"
>;

/** Each site has its own Stripe account (ADR-011). A site without keys sells nothing online. */
export function stripeCredentials(
  tenant: TenantSlug,
  env: StripeEnv = getEnv(),
): StripeCredentials {
  const [secretKey, webhookSecret] =
    tenant === "upwilling"
      ? [env.STRIPE_SECRET_KEY__UPWILLING, env.STRIPE_WEBHOOK_SECRET__UPWILLING]
      : [env.STRIPE_SECRET_KEY__CAREERBOOST, env.STRIPE_WEBHOOK_SECRET__CAREERBOOST];
  if (secretKey === undefined || webhookSecret === undefined) {
    throw new AppError("SERVICE_UNAVAILABLE", "Le paiement en ligne est indisponible.", {
      status: 503,
      context: { tenant },
    });
  }
  return { secretKey, webhookSecret };
}

/**
 * Two retries are safe: every call we make carries an idempotency key. `config` lets the tests aim at a local
 * server instead of Stripe.
 */
export function stripeClient(secretKey: string, config: Stripe.StripeConfig = {}): Stripe {
  return new Stripe(secretKey, {
    timeout: 5_000,
    maxNetworkRetries: 2,
    telemetry: false,
    ...config,
  });
}

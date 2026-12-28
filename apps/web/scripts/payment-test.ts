/**
 * Opens one test payment (ADR-011 update): `pnpm payment:test [site]` from apps/web, site = upwilling (default) or
 * careerboost. Creates a synthetic order, asks Stripe (the simulator: `pnpm stripe:simulator`) for its payment page
 * and prints the address to open in a browser. The order then changes in the admin, « Ventes » → « Commandes »,
 * once the worker has run. Local only.
 */
import { randomUUID } from "node:crypto";

import { getPayload } from "payload";

import { getEnv } from "../src/lib/env";
import { openPaymentPage } from "../src/modules/commerce/services/checkout";
import { placeOrder } from "../src/modules/commerce/services/orders";
import { stripeFor } from "../src/modules/commerce/services/stripe-client";
import { TENANT_SLUGS } from "../src/modules/core";
import { siteUrl } from "../src/modules/core/tenancy/site-url";
import config from "../src/payload.config";

const env = getEnv();
if (env.DEPLOY_ENV !== "local" || env.STRIPE_API_URL === undefined) {
  throw new Error(
    "payment:test only runs with DEPLOY_ENV=local and the simulator (STRIPE_API_URL).",
  );
}
const tenant = TENANT_SLUGS.find((slug) => slug === (process.argv[2] ?? "upwilling"));
if (tenant === undefined) {
  throw new Error(`Unknown site: use ${TENANT_SLUGS.join(" or ")}.`);
}

const payload = await getPayload({ config });
try {
  const { docs } = await payload.find({
    collection: "tenants",
    where: { slug: { equals: tenant } },
    depth: 0,
    overrideAccess: true,
  });
  if (docs[0] === undefined) {
    throw new Error(`tenant '${tenant}' is missing: run the migrations`);
  }
  const site = { tenant, tenantId: docs[0].id };
  const { reference } = await placeOrder(payload, site, {
    reference: `test-${randomUUID()}`,
    customer: { name: "Cliente Exemple", email: "cliente@example.test" },
    items: [{ label: "Commande d’essai", quantity: 2, unitPriceCents: 1_250 }],
  });
  const home = siteUrl(tenant, env);
  const url = await openPaymentPage(payload, stripeFor(tenant), site, {
    reference,
    successUrl: `${home}/?paiement=termine`,
    cancelUrl: `${home}/?paiement=abandonne`,
  });
  process.stdout.write(`Order ${reference}\nOpen ${url}\n`);
} finally {
  await payload.destroy();
}

import type { Payload } from "payload";
import type Stripe from "stripe";

import { AppError } from "../../../lib/errors";
import type { TenantSlug } from "../../core";
import { findOrder } from "./orders";

/**
 * Opens the hosted payment page for an order and returns its address. Safe to call again: the idempotency key is
 * the order's reference, so Stripe answers with the same page instead of opening a second one. An order has one
 * payment page, valid 24 hours (Stripe's default, also how long Stripe keeps the key); after that the order is
 * cancelled and the customer orders again.
 */
export async function createCheckoutSession(
  payload: Payload,
  stripe: Stripe,
  args: { tenant: TenantSlug; tenantId: number; reference: string; siteOrigin: string },
): Promise<string> {
  const order = await findOrder(payload, args.tenantId, args.reference);
  if (order === null) {
    throw new AppError("NOT_FOUND", "Commande introuvable.", { status: 404 });
  }
  if (order.method !== "card" || order.status !== "awaiting_payment") {
    throw new AppError("BAD_REQUEST", "Cette commande ne peut pas être payée en ligne.", {
      status: 400,
    });
  }
  // Read back by the webhook: tells which order was paid, and for which site.
  const metadata = { orderReference: order.reference, tenant: args.tenant };
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        locale: "fr",
        customer_email: order.customerEmail,
        client_reference_id: order.reference,
        metadata,
        payment_intent_data: { metadata },
        line_items: [
          {
            quantity: order.participants.length,
            price_data: {
              currency: order.currency,
              unit_amount: order.unitPriceCents,
              product_data: { name: order.sessionLabel },
            },
          },
        ],
        // Shown to the customer only: the webhook, never this page, confirms the payment.
        success_url: `${args.siteOrigin}/commande/merci`,
        cancel_url: `${args.siteOrigin}/commande/annulee`,
      },
      { idempotencyKey: `checkout:${args.tenant}:${order.reference}` },
    );
  } catch (error) {
    throw new AppError("SERVICE_UNAVAILABLE", "Le paiement en ligne est indisponible.", {
      status: 503,
      cause: error,
    });
  }
  if (session.url === null) {
    throw new AppError("SERVICE_UNAVAILABLE", "Le paiement en ligne est indisponible.", {
      status: 503,
      context: { stripeSessionId: session.id },
    });
  }
  // If this write fails, the payment still works: the webhook finds the order through the metadata.
  await payload.update({
    collection: "orders",
    id: order.id,
    data: { stripeSessionId: session.id },
    depth: 0,
    overrideAccess: true,
  });
  return session.url;
}

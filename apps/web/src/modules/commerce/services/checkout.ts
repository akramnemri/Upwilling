import type { Payload } from "payload";
import type Stripe from "stripe";

import { AppError } from "../../../lib/errors";
import { assertSiteMaySell } from "./legal-settings";
import { findOrder, lockOrder, updateLockedOrder, type CommerceSite } from "./orders";
import { paymentUnavailable } from "./stripe-client";
import { inTransaction } from "./transaction";

/**
 * Opens the hosted payment page for an order and returns its address. Safe to call again: the idempotency key is
 * the order's reference, so Stripe answers with the same page instead of opening a second one. An order has one
 * payment page, valid 24 hours (Stripe's default, also how long Stripe keeps the key); after that the order is
 * abandoned and the customer orders again.
 */
export async function openPaymentPage(
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  args: {
    reference: string;
    /** Absolute addresses on the site. Shown to the customer only: the webhook, never these pages, confirms. */
    successUrl: string;
    cancelUrl: string;
  },
): Promise<string> {
  await assertSiteMaySell(payload, site);
  const order = await findOrder(payload, site.tenantId, args.reference);
  if (order === null) {
    throw new AppError("NOT_FOUND", "Commande introuvable.", { status: 404 });
  }
  if (order.status !== "awaiting_payment" || !order.customerEmail) {
    throw new AppError("BAD_REQUEST", "Cette commande ne peut pas être payée en ligne.", {
      status: 400,
      context: { reference: order.reference, status: order.status },
    });
  }
  // Read back by the webhook: tells which order was paid, and for which site.
  const metadata = { orderReference: order.reference, tenant: site.tenant };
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
        line_items: order.items.map(({ label, quantity, unitPriceCents }) => ({
          quantity,
          price_data: {
            currency: order.currency,
            unit_amount: unitPriceCents,
            product_data: { name: label },
          },
        })),
        success_url: args.successUrl,
        cancel_url: args.cancelUrl,
      },
      { idempotencyKey: `checkout:${site.tenant}:${order.reference}` },
    );
  } catch (error) {
    throw paymentUnavailable({ tenant: site.tenant, reference: order.reference }, error);
  }
  if (session.url === null) {
    throw paymentUnavailable({ tenant: site.tenant, stripeSessionId: session.id });
  }
  // If this write fails, the payment still works: the webhook finds the order through the metadata.
  await inTransaction(payload, async (req) => {
    // The webhook may have paid the order meanwhile: then there is nothing left to write.
    const current = await lockOrder(req, site.tenantId, order.reference);
    if (current.status === "awaiting_payment") {
      await updateLockedOrder(req, current, { stripeSessionId: session.id });
    }
  });
  return session.url;
}

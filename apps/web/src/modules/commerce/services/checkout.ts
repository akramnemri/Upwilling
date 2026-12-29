import type { Payload, PayloadRequest } from "payload";
import type Stripe from "stripe";

import { AppError, normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { assertSiteMaySell } from "./legal-settings";
import { findOrder, lockOrder, updateLockedOrder, type CommerceSite } from "./orders";
import { paymentUnavailable } from "./stripe-client";
import { inTransaction } from "./transaction";

const STRIPE_MIN_PAGE_SECONDS = 30 * 60;

/**
 * Opens the hosted payment page for an order and returns its address. Safe to call again: the idempotency key is
 * the order's reference, so Stripe answers with the same page instead of opening a second one. An order has one
 * payment page, valid 24 hours (Stripe's default, also how long Stripe keeps the key) or `lifeMinutes`; after that the order
 * is abandoned and the customer orders again.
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
    /**
     * A shorter life for the page, counted from the order's creation: a repeated call must send Stripe the same end. Stripe wants
     * at least 30 minutes left when it opens the page, so allow a few more.
     */
    lifeMinutes?: number;
    /** Only cards (and the wallets that hold them): for what cannot wait days for a delayed payment, such as a seat. */
    cardOnly?: boolean;
    /**
     * Called once per order, in the transaction that saves its page: for the seller's statistics (Task 7.5). It must not throw,
     * or the page would be refused to the customer.
     */
    onFirstOpened?: (req: PayloadRequest) => Promise<void>;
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
  let expiresAt: number | undefined;
  if (args.lifeMinutes !== undefined) {
    expiresAt = Math.floor(new Date(order.createdAt).getTime() / 1000) + args.lifeMinutes * 60;
    if (expiresAt - Date.now() / 1000 < STRIPE_MIN_PAGE_SECONDS) {
      throw new AppError("BAD_REQUEST", "Cette demande est trop ancienne. Merci de recommencer.", {
        status: 409,
        context: { reference: order.reference },
      });
    }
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
        ...(expiresAt === undefined ? {} : { expires_at: expiresAt }),
        ...(args.cardOnly === true ? { allowed_payment_method_types: ["card" as const] } : {}),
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
      if (!current.stripeSessionId) {
        await args.onFirstOpened?.(req);
      }
    }
  });
  return session.url;
}

/**
 * The address of the page already opened for an order, to come back to it: `null` when there is none, or when nobody can pay
 * on it any more. Unlike a repeated `openPaymentPage`, it works until the page's last minute.
 */
export async function findOpenPaymentPage(
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  reference: string,
): Promise<string | null> {
  const order = await findOrder(payload, site.tenantId, reference);
  if (order?.status !== "awaiting_payment" || !order.stripeSessionId) {
    return null;
  }
  try {
    const session = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
    return session.status === "open" ? session.url : null;
  } catch (error) {
    throw paymentUnavailable({ tenant: site.tenant, reference }, error);
  }
}

/**
 * `closed`: nobody can pay on it any more. `used`: the customer already paid there, or started to. `unknown`: Stripe
 * did not answer, so the page may still be open.
 */
export type ClosedPage = "closed" | "used" | "unknown";

/**
 * Closes an order's payment page at Stripe, when the customer chose something else instead. Never throws for Stripe: a
 * page that stays open is a risk of a second payment, which the seller of the order must be ready for anyway. The
 * order itself changes only through the webhook, like any other.
 */
export async function closePaymentPage(
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  reference: string,
): Promise<ClosedPage> {
  const order = await findOrder(payload, site.tenantId, reference);
  if (order?.status === "processing" || order?.status === "paid") {
    return "used";
  }
  if (order === null || order.status !== "awaiting_payment") {
    return "closed";
  }
  const sessionId = order.stripeSessionId;
  if (!sessionId) {
    // Never opened, or opened and its number not saved: we cannot tell.
    return "unknown";
  }
  const { sessions } = stripe.checkout;
  try {
    await sessions.expire(sessionId);
    return "closed";
  } catch (expireError) {
    // Stripe refuses to expire a page that is not open: its status says whether it was paid or had already expired.
    try {
      const { status } = await sessions.retrieve(sessionId);
      if (status === "complete") {
        return "used";
      }
      if (status === "expired") {
        return "closed";
      }
    } catch {
      // Stripe is down: the first error below says as much.
    }
    getLogger().warn(
      {
        operation: "commerce.closePaymentPage",
        tenant: site.tenant,
        reference,
        err: normalizeError(expireError),
      },
      "payment page not closed: it may still be paid",
    );
    return "unknown";
  }
}

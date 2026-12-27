import type { Payload } from "payload";
import type Stripe from "stripe";

import { AppError } from "../../../lib/errors";
import { NO_STORE } from "../../../lib/http/route-handler";
import { getLogger } from "../../../lib/logger";
import type { TenantSlug } from "../../core";
import { PROCESS_STRIPE_EVENT_TASK } from "../jobs/process-stripe-event";
import { isHandledEvent } from "../services/order-status";
import { inTransaction } from "../services/transaction";

const invalid = (reason: string, cause?: unknown) =>
  new AppError("BAD_REQUEST", "Requête invalide.", { status: 400, context: { reason }, cause });

async function alreadyStored(payload: Payload, eventId: string): Promise<boolean> {
  const { totalDocs } = await payload.count({
    collection: "stripe-events",
    where: { eventId: { equals: eventId } },
    overrideAccess: true,
  });
  return totalDocs > 0;
}

/**
 * Receives a Stripe event: check the signature on the raw body, store the event and queue its job in one transaction,
 * acknowledge. The site in the URL only chooses which secret to check against; the signature is what proves the event
 * comes from that site's Stripe account. System writes: Stripe has no user account.
 */
export async function handleStripeWebhook(
  request: Request,
  deps: {
    payload: Payload;
    tenant: TenantSlug;
    tenantId: number;
    stripe: Stripe;
    webhookSecret: string;
  },
): Promise<Response> {
  const { payload, tenant, tenantId } = deps;
  const signature = request.headers.get("stripe-signature");
  if (signature === null) {
    throw invalid("missing signature");
  }
  // The exact text Stripe signed: parsing and re-serializing the JSON would break the signature.
  const rawBody = await request.text();
  let event: Stripe.Event;
  try {
    event = deps.stripe.webhooks.constructEvent(rawBody, signature, deps.webhookSecret);
  } catch (error) {
    throw invalid("bad signature", error);
  }

  const log = getLogger().child({ operation: "commerce.stripeWebhook", tenant, eventId: event.id });
  const received = () => Response.json({ received: true }, { headers: NO_STORE });
  if (!isHandledEvent(event.type)) {
    return received();
  }
  const session = event.data.object as Stripe.Checkout.Session;
  const orderReference = session.metadata?.orderReference;
  if (orderReference === undefined || session.metadata?.tenant !== tenant) {
    // A payment made outside the site (e.g. a payment link created by hand): not an order of ours.
    log.warn("stripe event without an order of this site, ignored");
    return received();
  }
  if (session.amount_total === null || session.currency === null) {
    throw invalid("session without an amount");
  }

  const data = {
    tenant: tenantId,
    eventId: event.id,
    type: event.type,
    sessionId: session.id,
    orderReference,
    paymentStatus: session.payment_status,
    amountCents: session.amount_total,
    currency: session.currency,
  };
  try {
    await inTransaction(payload, async (req) => {
      const stored = await payload.create({
        collection: "stripe-events",
        data,
        depth: 0,
        overrideAccess: true,
        req,
      });
      await payload.jobs.queue({
        task: PROCESS_STRIPE_EVENT_TASK,
        input: { eventRecordId: stored.id },
        req,
      });
    });
  } catch (error) {
    // The unique event id refused a repeated delivery: it is already stored with its job. Any other failure goes
    // back to Stripe as an error, and Stripe sends the event again.
    if (!(await alreadyStored(payload, event.id))) {
      throw error;
    }
    log.info("stripe event already received");
  }
  return received();
}

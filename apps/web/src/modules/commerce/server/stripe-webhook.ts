import type { Payload } from "payload";
import Stripe from "stripe";
import { z } from "zod";

import { getEnv, type DeployEnv } from "../../../lib/env";
import { AppError } from "../../../lib/errors";
import { NO_STORE } from "../../../lib/http/route-handler";
import { getLogger } from "../../../lib/logger";
import { PROCESS_STRIPE_EVENT_TASK } from "../jobs/process-stripe-event";
import { PAYMENTS_QUEUE } from "../jobs/queue";
import { isHandledEvent } from "../services/order-status";
import type { CommerceSite } from "../services/orders";
import { inTransaction } from "../services/transaction";

/** The only facts we read from a Checkout session. */
const sessionSchema = z.object({
  id: z.string().min(1),
  payment_status: z.string().min(1),
  amount_total: z.number().int().nonnegative(),
  currency: z.string().min(1),
});
const metadataSchema = z.object({
  metadata: z.object({ orderReference: z.string().min(1), tenant: z.string() }),
});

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
  deps: { payload: Payload; site: CommerceSite; webhookSecret: string; deployEnv?: DeployEnv },
): Promise<Response> {
  const { payload, site } = deps;
  const signature = request.headers.get("stripe-signature");
  if (signature === null) {
    throw invalid("missing signature");
  }
  // The exact text Stripe signed: parsing and re-serializing the JSON would break the signature.
  const rawBody = await request.text();
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(rawBody, signature, deps.webhookSecret);
  } catch (error) {
    throw invalid("bad signature", error);
  }

  const log = getLogger().child({
    operation: "commerce.stripeWebhook",
    tenant: site.tenant,
    eventId: event.id,
  });
  const production = (deps.deployEnv ?? getEnv().DEPLOY_ENV) === "production";
  if (event.livemode !== production) {
    // Simulated money must never pay a real order, nor real money a test one (ADR-011 update, D5).
    throw invalid(production ? "test event in production" : "live event outside production");
  }
  const received = () => Response.json({ received: true }, { headers: NO_STORE });
  if (!isHandledEvent(event.type)) {
    return received();
  }
  const order = metadataSchema.safeParse(event.data.object);
  if (!order.success || order.data.metadata.tenant !== site.tenant) {
    // A payment made outside the site (e.g. a payment link created by hand): not an order of ours.
    log.warn("stripe event without an order of this site, ignored");
    return received();
  }
  const session = sessionSchema.safeParse(event.data.object);
  if (!session.success) {
    throw invalid("unexpected session content", session.error);
  }

  try {
    await inTransaction(payload, async (req) => {
      const stored = await payload.create({
        collection: "stripe-events",
        data: {
          tenant: site.tenantId,
          eventId: event.id,
          type: event.type,
          sessionId: session.data.id,
          orderReference: order.data.metadata.orderReference,
          paymentStatus: session.data.payment_status,
          amountCents: session.data.amount_total,
          currency: session.data.currency,
        },
        depth: 0,
        overrideAccess: true,
        req,
      });
      await payload.jobs.queue({
        task: PROCESS_STRIPE_EVENT_TASK,
        queue: PAYMENTS_QUEUE,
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

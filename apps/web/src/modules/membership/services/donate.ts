import { randomUUID } from "node:crypto";

import { createLocalReq, type Payload } from "payload";
import type Stripe from "stripe";

import { getEnv, type DeployEnv } from "../../../lib/env";
import { AppError } from "../../../lib/errors";
import { recordEvent } from "../../analytics/server";
import {
  inTransaction,
  openPaymentPage,
  placeOrder,
  type CommerceSite,
} from "../../commerce/server";
import { FEATURE_COPY } from "../../core";
import {
  DONATION_REFERENCE_PREFIX,
  PAYMENT_PAGE_MINUTES,
  type DonationInput,
} from "../donations/rules";
import { mayOpenPayments } from "./legal-readiness";

/**
 * Starts a one-time donation and gives the address of its payment page (Task 5.6, CB-04). Runs as the system: donors have no
 * account (ADR-031), and the caller has run every check. Each call is a new donation: two pages opened by mistake are
 * harmless, since nothing is owed until one is paid.
 *
 * In production, refused before anything is saved while the association's legal details are missing (ADR-030).
 *
 * If Stripe fails, the donation stays « En attente de paiement » and the person starts again: nobody received the address.
 */
export async function startDonation(
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  donation: DonationInput,
  returnTo: { successUrl: string; cancelUrl: string },
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
): Promise<string> {
  if (!(await mayOpenPayments(payload, site.tenantId, deployEnv))) {
    throw new AppError("SERVICE_UNAVAILABLE", FEATURE_COPY.donations.offMessage, {
      status: 503,
      context: { tenant: site.tenant, reason: "legal details missing" },
    });
  }
  const reference = `${DONATION_REFERENCE_PREFIX}${randomUUID()}`;
  await inTransaction(payload, async (req) => {
    await placeOrder(
      payload,
      site,
      {
        reference,
        customer: { name: donation.name, email: donation.email },
        items: [
          {
            label: "Don à l’association UpWilling Career Boost",
            quantity: 1,
            unitPriceCents: donation.amountCents,
          },
        ],
      },
      req,
    );
    await payload.create({
      collection: "donations",
      data: {
        tenant: site.tenantId,
        status: "pending_payment",
        amountCents: donation.amountCents,
        orderReference: reference,
      },
      depth: 0,
      overrideAccess: true,
      req,
    });
  });
  const url = await openPaymentPage(payload, stripe, site, {
    reference,
    ...returnTo,
    lifeMinutes: PAYMENT_PAGE_MINUTES,
  });
  // Never the amount: with a date, it can point to one donor (docs/analytics/events.md).
  await recordEvent(await createLocalReq({}, payload), site.tenant, {
    name: "donation_checkout_started",
    properties: { kind: "one_off" },
  });
  return url;
}

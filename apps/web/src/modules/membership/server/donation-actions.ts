"use server";

import { redirect } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { AppError, errorKinds, GENERIC_ERROR_MESSAGE } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { stripeFor } from "../../commerce/server";
import { FEATURE_COPY } from "../../core";
import {
  currentSiteFeatures,
  findTenantId,
  overLimit,
  overSiteLimit,
  RATE_LIMITED_MESSAGE,
  RATE_LIMITS,
  siteUrl,
  turnstileProblem,
} from "../../core/server";
import {
  DONATE_PATH,
  DONATION_THANKS_PATH,
  type DonationErrors,
  type DonationValues,
} from "../donations/rules";
import { parseDonation } from "../donations/validation";
import { startDonation } from "../services/donate";
import { requireMembershipSite } from "../services/membership-site";

/** `errors` name the fields to correct; `message` is for a refusal no field explains. */
export type DonationState =
  | { status: "idle" }
  | { status: "error"; errors: DonationErrors; message?: string; values: DonationValues };

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/**
 * Server action of the donation form (Task 5.6). No account (ADR-031): the site comes from the Host header, and everything
 * else is checked here. Next.js refuses an action whose Origin does not match the host (CSRF).
 */
export async function donateAction(
  _previous: DonationState,
  formData: FormData,
): Promise<DonationState> {
  const tenant = await requireMembershipSite();
  const values: DonationValues = {
    amount: text(formData, "amount"),
    otherAmount: text(formData, "otherAmount"),
    name: text(formData, "name"),
    email: text(formData, "email"),
  };
  const refuse = (message: string): DonationState => ({
    status: "error",
    errors: {},
    message,
    values,
  });
  const parsed = parseDonation(values);
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values };
  }
  let destination: string;
  try {
    // Kill switch, read from the database: off means off at once.
    if (!(await currentSiteFeatures(tenant)).donations) {
      return refuse(FEATURE_COPY.donations.offMessage);
    }
    if (await overLimit(RATE_LIMITS.donationPayment)) {
      return refuse(RATE_LIMITED_MESSAGE);
    }
    const home = siteUrl(tenant, getEnv());
    const problem = await turnstileProblem(formData, { form: "donation", siteAddress: home });
    if (problem !== null) {
      return refuse(problem);
    }
    // Last: only requests that passed everything else may use up what all visitors share.
    if (await overSiteLimit(RATE_LIMITS.donationPaymentSite, tenant)) {
      return refuse(RATE_LIMITED_MESSAGE);
    }
    destination = await startDonation(
      await getPayloadClient(),
      stripeFor(tenant),
      { tenant, tenantId: await findTenantId(tenant) },
      parsed.data,
      { successUrl: `${home}${DONATION_THANKS_PATH}`, cancelUrl: `${home}${DONATE_PATH}` },
    );
  } catch (error) {
    // Kinds only: a failed SQL insert quotes its parameters, here the donor's name and email.
    getLogger().error(
      { operation: "donation.start", tenant, errors: errorKinds(error) },
      "donation not started",
    );
    // An AppError's message is written for the person; anything else stays internal.
    return refuse(error instanceof AppError ? error.message : GENERIC_ERROR_MESSAGE);
  }
  // Outside the try: redirect() works by throwing.
  redirect(destination);
}

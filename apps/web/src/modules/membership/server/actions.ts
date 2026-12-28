"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { getEnv } from "../../../lib/env";
import { AppError, GENERIC_ERROR_MESSAGE, normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { stripeFor } from "../../commerce/server";
import { FEATURE_COPY } from "../../core";
import {
  ACCOUNT_PATHS,
  currentSiteFeatures,
  currentUser,
  findTenantId,
  overLimit,
  RATE_LIMITED_MESSAGE,
  RATE_LIMITS,
  siteUrl,
} from "../../core/server";
import { JOIN_PATH, OWN_MEMBERSHIP_PATH, PAYMENT_PARAM } from "../definitions";
import { startMembership, type JoinRefusal } from "../services/join";
import { requireMembershipSite } from "../services/membership-site";

/**
 * Server action of the joining form (Task 5.5). Thin: the site comes from the Host header, the person from their session
 * cookie, the amount from the plan in the database; only the plan's number, the payer's name and the declaration of age come
 * from the form. Next.js refuses an action whose Origin does not match the host (CSRF).
 */
export type JoinState =
  | { status: "idle" }
  | { status: "error"; message: string; values: { plan: string; name: string; adult: boolean } };

const formSchema = z.object({
  // Database ids are positive 32-bit integers; anything else is not one of ours.
  plan: z.coerce.number().int().positive().max(2_147_483_647),
  name: z.string().min(1).max(200),
  adult: z.literal(true),
});

const REFUSALS: Readonly<Record<JoinRefusal, string>> = {
  notReady: FEATURE_COPY.membership.offMessage,
  planClosed:
    "Cette formule n’est plus proposée. Rechargez la page pour voir les formules actuelles.",
  alreadyMember: "Votre adhésion est déjà active, et il est trop tôt pour la renouveler.",
  paymentInProgress:
    "Votre paiement précédent est en cours de traitement : ne payez pas une seconde fois. Son résultat apparaîtra dans « Mon adhésion ».",
  busy: "Votre demande a changé entre-temps, peut-être dans un autre onglet. Rechargez la page, puis recommencez.",
};

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
};

export async function joinAction(_previous: JoinState, formData: FormData): Promise<JoinState> {
  const tenant = await requireMembershipSite();
  const values = {
    plan: text(formData, "plan"),
    name: text(formData, "name"),
    adult: formData.get("adult") === "on",
  };
  const refuse = (message: string): JoinState => ({ status: "error", message, values });
  let destination: string = ACCOUNT_PATHS.login;
  try {
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user !== null) {
      // Kill switch, read from the database: off means off at once.
      if (!(await currentSiteFeatures(tenant)).membership) {
        return refuse(FEATURE_COPY.membership.offMessage);
      }
      const form = formSchema.safeParse(values);
      if (!form.success) {
        return refuse(
          "Choisissez une formule, indiquez votre nom et confirmez que vous êtes majeur.",
        );
      }
      if (await overLimit(RATE_LIMITS.membershipPayment)) {
        return refuse(RATE_LIMITED_MESSAGE);
      }
      const home = siteUrl(tenant, getEnv());
      const result = await startMembership(
        payload,
        stripeFor(tenant),
        { tenant, tenantId: await findTenantId(tenant) },
        {
          user,
          planId: form.data.plan,
          name: form.data.name,
          successUrl: `${home}${OWN_MEMBERSHIP_PATH}?${PAYMENT_PARAM}=termine`,
          cancelUrl: `${home}${JOIN_PATH}?${PAYMENT_PARAM}=abandonne`,
        },
      );
      if (!result.ok) {
        return refuse(REFUSALS[result.reason]);
      }
      destination = result.url;
    }
  } catch (error) {
    getLogger().error(
      { operation: "membership.join", err: normalizeError(error) },
      "membership not started",
    );
    // An AppError's message is written for the person; anything else stays internal.
    return refuse(error instanceof AppError ? error.message : GENERIC_ERROR_MESSAGE);
  }
  // Outside the try: redirect() works by throwing. To Stripe's page, or to the login page.
  redirect(destination);
}

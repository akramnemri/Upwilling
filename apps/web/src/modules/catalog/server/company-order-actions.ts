"use server";

import { notFound, redirect } from "next/navigation";
import type { Payload } from "payload";

import { getEnv } from "../../../lib/env";
import { AppError, errorKinds, GENERIC_ERROR_MESSAGE } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { stripeFor, type CommerceSite } from "../../commerce/server";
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
import {
  companyOrderHref,
  MAX_SEATS_PER_ORDER,
  PAYMENT_PARAM,
  type CompanyOrderErrors,
  type CompanyOrderValues,
} from "../company-orders/definitions";
import { parseCompanyOrder } from "../company-orders/validation";
import { requireCatalogSite } from "../services/catalog-site";
import {
  cancelCompanyOrder,
  resumeCompanyPayment,
  startCompanyOrder,
  type StartedOrder,
} from "../services/company-orders";
import { readId } from "./read-id";

/**
 * Server actions of the company orders (Task 7.1). Thin: the site comes from the Host header, the buyer from their session
 * cookie, the price from the database. Next.js refuses an action whose Origin does not match the host (CSRF).
 */

/** `errors` name the fields to correct; `message` is for a refusal no field explains. */
export type CompanyOrderState =
  | { status: "idle" }
  | {
      status: "error";
      errors: CompanyOrderErrors;
      message?: string;
      values: CompanyOrderValues;
    };
export type OrderButtonState = { status: "idle" } | { status: "error"; message: string };

const text = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};
const texts = (formData: FormData, name: string): string[] =>
  formData.getAll(name).map((value) => (typeof value === "string" ? value : ""));

function readValues(formData: FormData): CompanyOrderValues {
  const names = texts(formData, "participantName");
  const emails = texts(formData, "participantEmail");
  // One more than allowed is enough to refuse; a forged request does not get to send thousands back and forth.
  const lines = Math.min(Math.max(names.length, emails.length), MAX_SEATS_PER_ORDER + 1);
  return {
    companyName: text(formData, "companyName"),
    siren: text(formData, "siren"),
    billingAddress: text(formData, "billingAddress"),
    contactName: text(formData, "contactName"),
    onBehalfOfCompany: formData.get("onBehalfOfCompany") === "on",
    participants: Array.from({ length: lines }, (_, index) => ({
      name: names[index] ?? "",
      email: emails[index] ?? "",
    })),
  };
}

const CLOSED_MESSAGE = "Cette session n’est plus ouverte aux réservations.";

function refusal(result: Exclude<StartedOrder, { ok: true }>): string {
  switch (result.reason) {
    case "notReady":
      return FEATURE_COPY.companyOrders.offMessage;
    case "closed":
      return CLOSED_MESSAGE;
    case "tooLate":
      return "Cette session commence trop tôt pour une commande en ligne. Contactez l’académie.";
    case "noOnlinePrice":
      return "Cette formation ne peut pas être commandée en ligne. Demandez-nous un devis.";
    case "priceChanged":
      return "Le prix a changé depuis l’ouverture de cette page. Rechargez-la pour voir le nouveau prix.";
    case "notEnoughSeats":
      return result.seatsLeft === 0
        ? "Cette session est complète."
        : `Il ne reste que ${String(result.seatsLeft)} ${result.seatsLeft === 1 ? "place" : "places"} dans cette session. Réduisez le nombre de personnes ou choisissez une autre session.`;
    case "alreadyPending":
      return "Vous avez déjà une commande à payer pour cette session.";
  }
}

const siteOf = async (): Promise<CommerceSite & { home: string }> => {
  const tenant = await requireCatalogSite();
  return { tenant, tenantId: await findTenantId(tenant), home: siteUrl(tenant, getEnv()) };
};

function logFailure(operation: string, error: unknown): void {
  // Kinds only: a failed SQL insert quotes its parameters, here names and email addresses.
  getLogger().error({ operation, errors: errorKinds(error) }, "company order action failed");
}
/** An AppError's message is written for the person; anything else stays internal. */
const messageOf = (error: unknown): string =>
  error instanceof AppError ? error.message : GENERIC_ERROR_MESSAGE;

export async function startCompanyOrderAction(
  _previous: CompanyOrderState,
  formData: FormData,
): Promise<CompanyOrderState> {
  const values = readValues(formData);
  const refuse = (message: string, errors: CompanyOrderErrors = {}): CompanyOrderState => ({
    status: "error",
    errors,
    message,
    values,
  });
  const { home, ...site } = await siteOf();
  let destination: string = ACCOUNT_PATHS.login;
  try {
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user !== null) {
      // Kill switch, read from the database: off means off at once.
      if (!(await currentSiteFeatures(site.tenant)).companyOrders) {
        return refuse(FEATURE_COPY.companyOrders.offMessage);
      }
      const parsed = parseCompanyOrder(values);
      if (!parsed.ok) {
        return { status: "error", errors: parsed.errors, values };
      }
      const sessionId = readId(formData, "session");
      const shownUnitPriceCents = readId(formData, "unitPriceCents");
      if (sessionId === null || shownUnitPriceCents === null) {
        return refuse(CLOSED_MESSAGE);
      }
      if (await overLimit(RATE_LIMITS.companyOrder)) {
        return refuse(RATE_LIMITED_MESSAGE);
      }
      const result = await startCompanyOrder(payload, stripeFor(site.tenant), site, {
        user,
        sessionId,
        shownUnitPriceCents,
        order: parsed.data,
        home,
      });
      if (!result.ok && result.reason !== "alreadyPending") {
        return refuse(refusal(result));
      }
      const page = companyOrderHref(result.companyOrderId);
      destination = result.ok
        ? (result.url ?? `${page}?${PAYMENT_PARAM}=indisponible`)
        : `${page}?${PAYMENT_PARAM}=deja`;
    }
  } catch (error) {
    logFailure("catalog.startCompanyOrder", error);
    return refuse(messageOf(error));
  }
  // Outside the try: redirect() works by throwing. To Stripe's page, the order's page or the login page.
  redirect(destination);
}

/** What the two buttons of an order's page share: who acts, on which order; `work` gives where to go, or why not. */
async function onOwnOrder(
  operation: string,
  formData: FormData,
  work: (
    payload: Payload,
    site: CommerceSite,
    order: { user: { id: number }; companyOrderId: number; home: string },
  ) => Promise<{ to: string } | { refused: string } | null>,
): Promise<OrderButtonState> {
  const { home, ...site } = await siteOf();
  let destination: string = ACCOUNT_PATHS.login;
  let missing = false;
  try {
    const payload = await getPayloadClient();
    const user = await currentUser(payload);
    if (user !== null) {
      const companyOrderId = readId(formData, "order");
      const result =
        companyOrderId === null ? null : await work(payload, site, { user, companyOrderId, home });
      if (result !== null && "refused" in result) {
        return { status: "error", message: result.refused };
      }
      missing = result === null;
      destination = result?.to ?? "";
    }
  } catch (error) {
    logFailure(operation, error);
    return { status: "error", message: messageOf(error) };
  }
  if (missing) {
    notFound();
  }
  redirect(destination);
}

export async function resumeCompanyPaymentAction(
  _previous: OrderButtonState,
  formData: FormData,
): Promise<OrderButtonState> {
  return onOwnOrder("catalog.resumeCompanyPayment", formData, async (payload, site, order) => {
    if (!(await currentSiteFeatures(site.tenant)).companyOrders) {
      return { refused: FEATURE_COPY.companyOrders.offMessage };
    }
    if (await overLimit(RATE_LIMITS.companyOrder)) {
      return { refused: RATE_LIMITED_MESSAGE };
    }
    const result = await resumeCompanyPayment(payload, stripeFor(site.tenant), site, order);
    if (result.ok) {
      return { to: result.url };
    }
    switch (result.reason) {
      case "notFound":
        return null;
      case "notReady":
        return { refused: FEATURE_COPY.companyOrders.offMessage };
      case "notPayable":
        return {
          refused: "Cette commande ne peut plus être payée. Rechargez la page pour voir son état.",
        };
    }
  });
}

/** Works with the switch off too: the seats must not stay held. */
export async function cancelCompanyOrderAction(
  _previous: OrderButtonState,
  formData: FormData,
): Promise<OrderButtonState> {
  return onOwnOrder("catalog.cancelCompanyOrder", formData, async (payload, site, order) => {
    const { user, companyOrderId } = order;
    const stripe = stripeFor(site.tenant);
    const result = await cancelCompanyOrder(payload, stripe, site, user, companyOrderId);
    if (result.ok) {
      return { to: companyOrderHref(companyOrderId) };
    }
    return result.reason === "notFound"
      ? null
      : { refused: "Cette commande est déjà payée : contactez l’académie pour l’annuler." };
  });
}

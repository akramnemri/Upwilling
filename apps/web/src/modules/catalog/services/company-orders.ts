import { randomUUID } from "node:crypto";

import type { Payload, PayloadRequest, TypedUser } from "payload";
import type Stripe from "stripe";

import { getEnv, type DeployEnv } from "../../../lib/env";
import { normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import type { CompanyOrder } from "../../../payload-types";
import {
  closePaymentPage,
  findLegalSettings,
  findOpenPaymentPage,
  findOrder,
  inTransaction,
  openPaymentPage,
  placeOrder,
  type CommerceSite,
} from "../../commerce/server";
import { dayToDate } from "../../commerce";
import { missingInvoiceDetails } from "../../core";
import { companyPrice } from "../company-orders/amounts";
import {
  COMPANY_ORDER_PREFIX,
  companyOrderHref,
  ORDER_LEAD_MINUTES,
  PAYMENT_PAGE_MINUTES,
  PAYMENT_PARAM,
  payableUntil,
  type AskedReductions,
  type CompanyOrderInput,
} from "../company-orders/definitions";
import {
  MAX_AWAITED_TRANSFERS,
  releaseMoment,
  transferSchedule,
  type TransferSchedule,
} from "../company-orders/transfer";
import { formatSessionDates } from "../sessions/session-dates";
import { queueCompanyInvoice } from "../tasks/queue-company-invoice";
import { moveCompanyOrder, readCompanyOrder } from "./company-order-state";
import { findPricing, lockPromoCode, type RefusedReductions } from "./company-pricing";
import {
  countTakenSeats,
  holdCompanySeats,
  lockOpenSession,
  lockSession,
  releaseCompanySeats,
} from "./seats";

/**
 * A company orders seats in a public session and pays by card (Task 7.1; AC-03, ADR-032) or by transfer (Task 7.3; AC-08,
 * ADR-042). Runs as the system (nobody may write these through the API) for the buyer given by the caller, who has checked
 * their session. What follows a payment is in company-order-payment.ts; what a manager does with a transfer, in
 * company-transfers.ts.
 */

type Buyer = Pick<TypedUser, "id" | "email">;

const relationId = (relation: number | { id: number }): number =>
  typeof relation === "object" ? relation.id : relation;

/**
 * Whether seats may be sold: in production, not before the academy's legal details are entered and its sales settings
 * validated (ADR-011 update, D5). Read from the database: completing them opens sales at once. A payment already made is
 * always recorded.
 */
export async function companyOrdersOpen(
  payload: Payload,
  site: CommerceSite,
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
): Promise<boolean> {
  if (deployEnv !== "production") {
    return true;
  }
  const { docs } = await payload.find({
    collection: "site-settings",
    where: { tenant: { equals: site.tenantId } },
    select: { legal: true },
    depth: 0,
    limit: 1,
    // Public values.
    overrideAccess: false,
  });
  const missing = missingInvoiceDetails(docs[0]?.legal);
  const { confirmed } = await findLegalSettings(payload, site);
  if (missing.length > 0 || !confirmed) {
    getLogger().warn(
      { operation: "catalog.companyOrdersOpen", missing, confirmed },
      "company orders closed: legal details or sales settings missing",
    );
    return false;
  }
  return true;
}

/**
 * The days of a transfer for a session, as things are now. Null when it cannot be paid that way: the session is too near or, in
 * production, nobody entered the academy's account. The switch « Paiement par virement » is the caller's to check.
 */
export async function findTransferSchedule(
  payload: Payload,
  site: CommerceSite,
  startsAt: Date,
  now: Date = new Date(),
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
  req?: PayloadRequest,
): Promise<TransferSchedule | null> {
  const { bank, paymentTermsDays } = await findLegalSettings(payload, site, req);
  if (deployEnv === "production" && bank === null) {
    getLogger().warn(
      { operation: "catalog.findTransferSchedule" },
      "transfers closed: the academy's bank details are missing",
    );
    return null;
  }
  return transferSchedule(now, startsAt, paymentTermsDays);
}

async function countAwaitedTransfers(req: PayloadRequest, buyerId: number): Promise<number> {
  const { totalDocs } = await req.payload.count({
    collection: "company-orders",
    where: {
      and: [
        { buyer: { equals: buyerId } },
        { status: { equals: "pending_payment" } },
        { paymentMethod: { equals: "transfer" } },
      ],
    },
    overrideAccess: true,
    req,
  });
  return totalDocs;
}

export type CompanyOrderRequest = {
  user: Buyer;
  sessionId: number;
  /** The price per person the buyer saw, reduction deducted. Never used as the price: a different one stops the order. */
  shownUnitPriceCents: number;
  order: CompanyOrderInput;
  asked: AskedReductions;
  /** By transfer, with the buyer's own purchase order number if any. By card without it. */
  transfer?: { purchaseOrderNumber: string | null };
  /** Address of the site, for Stripe to send the buyer back. */
  home: string;
};

export type StartedOrder =
  /**
   * `url` is null for a transfer, and when Stripe did not answer: the order and its seats are kept, and can be paid from its page.
   */
  | { ok: true; companyOrderId: number; url: string | null }
  /** The buyer has an unpaid order for this session already: pay it or cancel it first. */
  | { ok: false; reason: "alreadyPending"; companyOrderId: number }
  | { ok: false; reason: "notEnoughSeats"; seatsLeft: number }
  /** A reduction they asked for is not theirs: they choose again, rather than pay more than they expect. */
  | { ok: false; reason: "reductionRefused"; refused: RefusedReductions }
  | {
      ok: false;
      reason:
        /** Production, and something the law asks for is missing. */
        | "notReady"
        /** Unknown, cancelled or started session, or a training that is no longer published. */
        | "closed"
        /** Too close to the start to be sure of the payment. */
        | "tooLate"
        /** « Sur devis », or a VAT regime not supported yet. */
        | "noOnlinePrice"
        | "priceChanged"
        /** The session is too near for a transfer, or the academy's bank details are missing (production). */
        | "noTransfer"
        /** The buyer has too many orders waiting for a transfer. */
        | "tooManyTransfers";
    };

/** The same at every call: Stripe refuses to reopen a page that differs. */
const returnTo = (home: string, companyOrderId: number) => ({
  successUrl: `${home}${companyOrderHref(companyOrderId)}?${PAYMENT_PARAM}=termine`,
  cancelUrl: `${home}${companyOrderHref(companyOrderId)}`,
});

const openPage = (
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  { id, orderReference }: Pick<CompanyOrder, "id" | "orderReference">,
  home: string,
): Promise<string> =>
  openPaymentPage(payload, stripe, site, {
    reference: orderReference,
    ...returnTo(home, id),
    lifeMinutes: PAYMENT_PAGE_MINUTES,
    // A delayed payment (SEPA debit) takes days: longer than the seats are kept.
    cardOnly: true,
  });

/**
 * Holds the seats, saves the order, then opens its payment page. One transaction, with the session locked: two companies after
 * the last seats go one after the other, and a double click finds the first click's order.
 */
export async function startCompanyOrder(
  payload: Payload,
  /** Null only for a transfer, which never needs it. */
  stripe: Stripe | null,
  site: CommerceSite,
  request: CompanyOrderRequest,
  now: Date = new Date(),
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
): Promise<StartedOrder> {
  if (!(await companyOrdersOpen(payload, site, deployEnv))) {
    return { ok: false, reason: "notReady" };
  }
  const { user, sessionId, order, asked, transfer } = request;
  const seats = order.participants.length;
  const saved = await inTransaction(
    payload,
    async (req): Promise<Exclude<StartedOrder, { ok: true }> | CompanyOrder> => {
      const session = await lockOpenSession(req, sessionId, now);
      if (session === null || relationId(session.tenant ?? 0) !== site.tenantId) {
        return { ok: false, reason: "closed" };
      }
      const pending = await payload.find({
        collection: "company-orders",
        where: {
          and: [
            { session: { equals: sessionId } },
            { buyer: { equals: user.id } },
            { status: { equals: "pending_payment" } },
          ],
        },
        depth: 0,
        limit: 1,
        overrideAccess: true,
        req,
      });
      if (pending.docs[0] !== undefined) {
        return { ok: false, reason: "alreadyPending", companyOrderId: pending.docs[0].id };
      }
      const startsAt = new Date(session.startsAt);
      if (startsAt.getTime() - now.getTime() < ORDER_LEAD_MINUTES * 60_000) {
        return { ok: false, reason: "tooLate" };
      }
      const schedule =
        transfer === undefined
          ? null
          : await findTransferSchedule(payload, site, startsAt, now, deployEnv, req);
      if (transfer !== undefined) {
        if (schedule === null) {
          return { ok: false, reason: "noTransfer" };
        }
        // Not locked: two orders at the same instant may exceed it by one, which harms nobody.
        if ((await countAwaitedTransfers(req, user.id)) >= MAX_AWAITED_TRANSFERS) {
          return { ok: false, reason: "tooManyTransfers" };
        }
      }
      const training = await payload.findByID({
        collection: "trainings",
        id: relationId(session.training),
        select: { title: true, onQuote: true, priceExclTaxCents: true },
        draft: false,
        depth: 0,
        overrideAccess: true,
        req,
      });
      if (asked.promoCode !== "") {
        await lockPromoCode(req, site.tenantId, asked.promoCode);
      }
      const { pricing, promoCodeId, refused } = await findPricing(
        req,
        site,
        training,
        { id: user.id, asked },
        now,
      );
      if (pricing === null) {
        return { ok: false, reason: "noOnlinePrice" };
      }
      if (Object.keys(refused).length > 0) {
        return { ok: false, reason: "reductionRefused", refused };
      }
      const price = companyPrice(pricing, seats);
      if (price.unitPriceCents !== request.shownUnitPriceCents) {
        return { ok: false, reason: "priceChanged" };
      }
      const seatsLeft = Math.max(0, session.capacity - (await countTakenSeats(req, sessionId)));
      if (seatsLeft < seats) {
        return { ok: false, reason: "notEnoughSeats", seatsLeft };
      }

      const { unitPriceCents, totalCents, reduction } = price;
      const reference = `${COMPANY_ORDER_PREFIX}${randomUUID()}`;
      const dates = formatSessionDates(startsAt, new Date(session.endsAt));
      await placeOrder(
        payload,
        site,
        {
          reference,
          customer: { name: order.companyName, email: user.email },
          items: [
            {
              // Commerce accepts 250 characters; a title has no limit. The price is the reduced one: Stripe has no other line.
              label: `Formation « ${training.title.slice(0, 100)} », ${dates}${reduction === null ? "" : ` (${reduction.label})`}`,
              quantity: seats,
              unitPriceCents,
            },
          ],
        },
        req,
      );
      const created = await payload.create({
        collection: "company-orders",
        data: {
          ...order,
          unitPriceCents,
          totalCents,
          vatNote: pricing.vatNote,
          ...(reduction !== null && {
            reductionKind: reduction.kind,
            reductionLabel: reduction.label,
            reductionUnitCents: reduction.unitCents,
          }),
          // Only when it is the one that applies: otherwise the buyer keeps their code.
          ...(reduction?.kind === "code" && {
            reductionCode: pricing.code?.code ?? null,
            promoCode: promoCodeId,
          }),
          tenant: site.tenantId,
          status: "pending_payment",
          paymentMethod: schedule === null ? "card" : "transfer",
          ...(schedule !== null && {
            purchaseOrderNumber: transfer?.purchaseOrderNumber ?? null,
            dueOn: dayToDate(schedule.dueOn).toISOString(),
            heldUntil: dayToDate(schedule.heldUntil).toISOString(),
          }),
          session: sessionId,
          trainingTitle: training.title,
          seats,
          buyer: user.id,
          orderReference: reference,
        },
        depth: 0,
        overrideAccess: true,
        req,
      });
      const until = schedule === null ? {} : { until: releaseMoment(schedule) };
      await holdCompanySeats(req, session, { companyOrderId: created.id, seats, ...until }, now);
      if (schedule !== null) {
        // The invoice says where to send the money, and by when.
        await queueCompanyInvoice(req, created.id);
      }
      return created;
    },
  );
  if ("ok" in saved) {
    return saved;
  }
  const log = getLogger().child({
    operation: "catalog.startCompanyOrder",
    companyOrderId: saved.id,
    sessionId,
    seats,
  });
  log.info("seats held for a company");
  if (saved.paymentMethod === "transfer" || stripe === null) {
    return { ok: true, companyOrderId: saved.id, url: null };
  }
  // Outside the transaction: a call to Stripe may take seconds, and must not hold the session meanwhile.
  try {
    const url = await openPage(payload, stripe, site, saved, request.home);
    return { ok: true, companyOrderId: saved.id, url };
  } catch (error) {
    log.error({ err: normalizeError(error) }, "payment page not opened: the order waits");
    return { ok: true, companyOrderId: saved.id, url: null };
  }
}

/** The buyer's own order, or nothing: somebody else's looks like one that does not exist. */
async function findOwn(
  payload: Payload,
  site: CommerceSite,
  user: Pick<Buyer, "id">,
  companyOrderId: number,
): Promise<CompanyOrder | null> {
  const { docs } = await payload.find({
    collection: "company-orders",
    where: {
      and: [
        { id: { equals: companyOrderId } },
        { tenant: { equals: site.tenantId } },
        { buyer: { equals: user.id } },
      ],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  });
  return docs[0] ?? null;
}

export type ResumedPayment =
  { ok: true; url: string } | { ok: false; reason: "notFound" | "notReady" | "notPayable" };

/** The payment page of an unpaid order again, until it closes. */
export async function resumeCompanyPayment(
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  request: { user: Pick<Buyer, "id">; companyOrderId: number; home: string },
  now: Date = new Date(),
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
): Promise<ResumedPayment> {
  const found = await findOwn(payload, site, request.user, request.companyOrderId);
  if (found === null) {
    return { ok: false, reason: "notFound" };
  }
  if (!(await companyOrdersOpen(payload, site, deployEnv))) {
    return { ok: false, reason: "notReady" };
  }
  if (
    // One order, one means of payment: a card on top of an awaited transfer could pay twice.
    found.paymentMethod !== "card" ||
    found.status !== "pending_payment" ||
    payableUntil(new Date(found.createdAt)) <= now
  ) {
    return { ok: false, reason: "notPayable" };
  }
  const open = await findOpenPaymentPage(payload, stripe, site, found.orderReference);
  if (open !== null) {
    return { ok: true, url: open };
  }
  const order = await findOrder(payload, site.tenantId, found.orderReference);
  if (order?.status !== "awaiting_payment" || order.stripeSessionId) {
    // Paid or closed a moment ago: the webhook is on its way.
    return { ok: false, reason: "notPayable" };
  }
  return { ok: true, url: await openPage(payload, stripe, site, found, request.home) };
}

export type CancelledOrder =
  | { ok: true }
  /** `paid`: too late, the money has arrived or is on its way. */
  | { ok: false; reason: "notFound" | "paid" };

/**
 * The buyer gives up an unpaid order: its page is closed at Stripe first, then its seats are freed. If Stripe does not answer we
 * go on: should the page be paid after all, the order becomes « à rembourser ».
 */
export async function cancelCompanyOrder(
  payload: Payload,
  /** Asked for only when there is a page to close: a transfer has none. */
  stripe: Stripe | (() => Stripe),
  site: CommerceSite,
  user: Pick<Buyer, "id">,
  companyOrderId: number,
  now: Date = new Date(),
): Promise<CancelledOrder> {
  const found = await findOwn(payload, site, user, companyOrderId);
  if (found === null) {
    return { ok: false, reason: "notFound" };
  }
  if (found.status === "cancelled") {
    return { ok: true };
  }
  if (
    found.status !== "pending_payment" ||
    (found.paymentMethod === "card" &&
      (await closePaymentPage(
        payload,
        typeof stripe === "function" ? stripe() : stripe,
        site,
        found.orderReference,
      )) === "used")
  ) {
    return { ok: false, reason: "paid" };
  }
  return releaseUnpaidOrder(payload, found, now);
}

/** Ends an order nobody has paid, for its buyer or for a manager who checked they may. */
export async function releaseUnpaidOrder(
  payload: Payload,
  found: Pick<CompanyOrder, "id" | "session">,
  now: Date,
): Promise<CancelledOrder> {
  return inTransaction(payload, async (req) => {
    const session = await lockSession(req, relationId(found.session));
    const order = await readCompanyOrder(req, found.id);
    if (session === null || order === null) {
      return { ok: false, reason: "notFound" };
    }
    if (order.status === "pending_payment") {
      await moveCompanyOrder(req, order, "cancelled");
      await releaseCompanySeats(req, session, order.id, now);
    }
    // Otherwise the webhook of the closed page, or a payment at the very last moment, came first.
    return order.status === "confirmed" || order.status === "to_refund"
      ? { ok: false, reason: "paid" }
      : { ok: true };
  });
}

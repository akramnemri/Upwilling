import { randomUUID } from "node:crypto";

import type { Payload, TypedUser } from "payload";
import type Stripe from "stripe";

import { getEnv, type DeployEnv } from "../../../lib/env";
import type { Membership, MembershipPlan, Order } from "../../../payload-types";
import { recordEvent } from "../../analytics/server";
import {
  closePaymentPage,
  findOrder,
  inTransaction,
  openPaymentPage,
  placeOrder,
  type CommerceSite,
} from "../../commerce/server";
import { ACTIVE_PLANS } from "../access";
import {
  canRenew,
  formatDuration,
  lastToEnd,
  MEMBERSHIP_REFERENCE_PREFIX,
  PAYMENT_PAGE_MS,
} from "../definitions";
import { mayOpenPayments } from "./legal-readiness";
import {
  findMemberships,
  idOf,
  lockMember,
  moveMembership,
  settleMemberships,
} from "./member-lock";

export type JoinRequest = {
  user: Pick<TypedUser, "id" | "email">;
  planId: number;
  /** The payer's name, for the payment and the receipt. */
  name: string;
  /** Where Stripe sends the person back. The same at every call: Stripe refuses to reopen a page that differs. */
  successUrl: string;
  cancelUrl: string;
};

export type JoinRefusal =
  /** Production, and the association's legal details are missing: they are printed on the receipt (ADR-030). */
  | "notReady"
  /** The plan is not on sale (any more). */
  | "planClosed"
  /** Already a member, and too early to renew. */
  | "alreadyMember"
  /** Their previous payment is being processed: a second page would make them pay twice. */
  | "paymentInProgress"
  /** Another tab changed something at the same moment. */
  | "busy";
export type JoinResult = { ok: true; url: string } | { ok: false; reason: JoinRefusal };

const refused = (reason: JoinRefusal): { ok: false; reason: JoinRefusal } => ({
  ok: false,
  reason,
});

/** Whether the page already opened for `pending` is the one this request asks for. */
function isSameRequest(
  pending: Membership,
  order: Order | null,
  plan: MembershipPlan,
  request: JoinRequest,
  now: Date,
): boolean {
  return (
    idOf(pending.plan) === plan.id &&
    // The plan may have been edited since.
    pending.planName === plan.name &&
    pending.amountCents === plan.amountCents &&
    pending.durationMonths === plan.durationMonths &&
    order?.status === "awaiting_payment" &&
    order.customerName === request.name &&
    order.customerEmail === request.user.email.toLowerCase() &&
    now.getTime() - new Date(pending.createdAt).getTime() < PAYMENT_PAGE_MS
  );
}

/**
 * Starts (or restarts) a membership and gives the address of its payment page (Task 5.5; CB-02). Safe to repeat: the same
 * request reopens the same page. Runs as the system (nobody may write these through the API) for the person given by
 * the caller, who has checked their session.
 *
 * Another choice replaces the pending one, whose page is closed at Stripe first: if it was already paid, nothing new
 * is opened. If Stripe does not answer, we go on: should both be paid, the second payment is marked « à rembourser »
 * (services/order-changes.ts).
 */
export async function startMembership(
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  request: JoinRequest,
  now: Date = new Date(),
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
): Promise<JoinResult> {
  if (!(await mayOpenPayments(payload, site.tenantId, deployEnv))) {
    return refused("notReady");
  }
  const memberId = request.user.id;
  const plans = await payload.find({
    collection: "membership-plans",
    where: {
      and: [
        { tenant: { equals: site.tenantId } },
        { id: { equals: request.planId } },
        ACTIVE_PLANS,
      ],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  });
  const plan = plans.docs[0];
  if (plan === undefined) {
    return refused("planClosed");
  }

  // Outside the transaction: a call to Stripe may take seconds, and must not hold a lock or a connection meanwhile.
  const replaced = await closeOtherPage(payload, stripe, site, plan, request, now);
  if (replaced === "used") {
    return refused("paymentInProgress");
  }

  const prepared = await inTransaction(payload, async (req) => {
    await lockMember(req, memberId);
    const { active } = await settleMemberships(req, site.tenantId, memberId, now);
    const latest = lastToEnd(active);
    if (latest !== undefined && !canRenew(latest.endsAt, now)) {
      return refused("alreadyMember");
    }
    const [pending] = await findMemberships(req, site.tenantId, memberId, ["pending_payment"]);
    if (pending !== undefined) {
      const order = await findOrder(payload, site.tenantId, pending.orderReference, req);
      if (order?.status === "processing") {
        return refused("paymentInProgress");
      }
      if (isSameRequest(pending, order, plan, request, now)) {
        return { ok: true as const, reference: pending.orderReference };
      }
      if (pending.id !== replaced) {
        return refused("busy");
      }
      await moveMembership(req, pending, "cancelled");
    }

    const reference = `${MEMBERSHIP_REFERENCE_PREFIX}${randomUUID()}`;
    await placeOrder(
      payload,
      site,
      {
        reference,
        customer: { name: request.name, email: request.user.email },
        items: [
          {
            label: `Adhésion « ${plan.name} », ${formatDuration(plan.durationMonths)}`,
            quantity: 1,
            unitPriceCents: plan.amountCents,
          },
        ],
      },
      req,
    );
    await payload.create({
      collection: "memberships",
      data: {
        tenant: site.tenantId,
        status: "pending_payment",
        member: memberId,
        plan: plan.id,
        planName: plan.name,
        amountCents: plan.amountCents,
        durationMonths: plan.durationMonths,
        renewalOf: latest?.id ?? null,
        orderReference: reference,
      },
      depth: 0,
      overrideAccess: true,
      req,
    });
    // Same transaction, under the person's lock: several clicks, or reopening the page, count once.
    await recordEvent(req, site.tenant, { name: "membership_checkout_started" });
    return { ok: true as const, reference };
  });
  if (!prepared.ok) {
    return prepared;
  }
  // If Stripe fails here, the membership stays pending and the next attempt opens its page.
  const url = await openPaymentPage(payload, stripe, site, {
    reference: prepared.reference,
    successUrl: request.successUrl,
    cancelUrl: request.cancelUrl,
  });
  return { ok: true, url };
}

/** Closes the page of a different pending choice. Gives that membership's id, null without one, or `used`. */
async function closeOtherPage(
  payload: Payload,
  stripe: Stripe,
  site: CommerceSite,
  plan: MembershipPlan,
  request: JoinRequest,
  now: Date,
): Promise<number | "used" | null> {
  const { docs } = await payload.find({
    collection: "memberships",
    where: {
      and: [
        { tenant: { equals: site.tenantId } },
        { member: { equals: request.user.id } },
        { status: { equals: "pending_payment" } },
      ],
    },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  });
  const pending = docs[0];
  if (pending === undefined) {
    return null;
  }
  const order = await findOrder(payload, site.tenantId, pending.orderReference);
  if (isSameRequest(pending, order, plan, request, now)) {
    return null;
  }
  const closed = await closePaymentPage(payload, stripe, site, pending.orderReference);
  return closed === "used" ? "used" : pending.id;
}

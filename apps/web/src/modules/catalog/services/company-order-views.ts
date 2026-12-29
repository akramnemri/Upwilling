import { createLocalReq, type Payload, type TypedUser } from "payload";

import type { CompanyOrder, PublicSession, Training } from "../../../payload-types";
import { parisDay, type Day } from "../../commerce";
import type { CommerceSite } from "../../commerce/server";
import type { AppliedReduction, CompanyPricing } from "../company-orders/amounts";
import {
  payableUntil,
  type AskedReductions,
  type CompanyOrderStatus,
  type PaymentMethod,
  type Participant,
} from "../company-orders/definitions";
import { findPricing, type RefusedReductions } from "./company-pricing";
import { countFreeSeats } from "./public-sessions";

/** What the pages of the company orders show (Task 7.1). Never cached: it is personal, about money, or about seats. */

export type OrderableSession = {
  readonly sessionId: number;
  readonly trainingId: number;
  readonly trainingTitle: string;
  readonly trainingSlug: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly location: string;
  readonly seatsLeft: number;
  /** Null when these seats are not sold online. */
  readonly pricing: CompanyPricing | null;
};

/** An open session and its training, read as a visitor. */
async function findOpenSession(
  payload: Payload,
  site: CommerceSite,
  sessionId: number,
  now: Date,
): Promise<{
  session: PublicSession;
  training: Pick<Training, "id" | "title" | "slug" | "onQuote" | "priceExclTaxCents">;
} | null> {
  const { docs } = await payload.find({
    collection: "public-sessions",
    where: {
      and: [
        { id: { equals: sessionId } },
        { tenant: { equals: site.tenantId } },
        { status: { equals: "open" } },
        { startsAt: { greater_than: now.toISOString() } },
      ],
    },
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  const session = docs[0];
  if (session === undefined) {
    return null;
  }
  const trainings = await payload.find({
    collection: "trainings",
    where: { id: { equals: session.training } },
    select: { title: true, slug: true, onQuote: true, priceExclTaxCents: true },
    draft: false,
    depth: 0,
    limit: 1,
    overrideAccess: false,
  });
  const training = trainings.docs[0];
  return training === undefined ? null : { session, training };
}

/** A session one may order seats in. `null` when there is none. A snapshot: `startCompanyOrder` decides. */
export async function findOrderableSession(
  payload: Payload,
  site: CommerceSite,
  sessionId: number,
  now: Date = new Date(),
): Promise<OrderableSession | null> {
  const found = await findOpenSession(payload, site, sessionId, now);
  if (found === null) {
    return null;
  }
  const { session, training } = found;
  const [free, { pricing }] = await Promise.all([
    countFreeSeats(payload, [session]),
    findPricing(await createLocalReq({}, payload), site, training, null, now),
  ]);
  return {
    sessionId: session.id,
    trainingId: training.id,
    trainingTitle: training.title,
    trainingSlug: training.slug,
    startsAt: new Date(session.startsAt),
    endsAt: new Date(session.endsAt),
    location: session.location,
    seatsLeft: free.get(session.id) ?? 0,
    pricing,
  };
}

/**
 * The price with the reductions a buyer asks for (Task 7.2), and those they cannot have. For the caller to show: nothing is
 * reserved, and `startCompanyOrder` checks everything again. `null`: the session is closed.
 */
export async function quoteCompanyOrder(
  payload: Payload,
  site: CommerceSite,
  request: { user: Pick<TypedUser, "id">; sessionId: number; asked: AskedReductions },
  now: Date = new Date(),
): Promise<{ pricing: CompanyPricing | null; refused: RefusedReductions } | null> {
  const found = await findOpenSession(payload, site, request.sessionId, now);
  if (found === null) {
    return null;
  }
  const buyer = { id: request.user.id, asked: request.asked };
  const req = await createLocalReq({}, payload);
  const { pricing, refused } = await findPricing(req, site, found.training, buyer, now);
  return { pricing, refused };
}

export type OwnCompanyOrder = {
  readonly id: number;
  readonly status: CompanyOrderStatus;
  readonly paymentMethod: PaymentMethod;
  /** The days of an order by transfer; null for a card. */
  readonly transfer: { readonly dueOn: Day; readonly heldUntil: Day } | null;
  readonly purchaseOrderNumber: string | null;
  /**
   * Until when it can be paid by card: null unless it waits for that. May be past, until the webhook or the deadline closes
   * it.
   */
  readonly payableUntil: Date | null;
  readonly trainingTitle: string;
  readonly session: {
    readonly startsAt: Date;
    readonly endsAt: Date;
    readonly location: string;
    readonly cancelled: boolean;
  } | null;
  readonly seats: number;
  readonly unitPriceCents: number;
  readonly totalCents: number;
  /** Already deducted from the price. */
  readonly reduction: (AppliedReduction & { readonly code: string | null }) | null;
  readonly vatNote: string;
  readonly paidAt: Date | null;
  readonly reference: string;
  readonly companyName: string | null;
  readonly siren: string | null;
  readonly billingAddress: string | null;
  readonly contactName: string | null;
  readonly participants: readonly Participant[];
};

const MAX_OWN_ORDERS = 50;

/** The person's own orders, latest first; only the one asked for with `id`. */
export async function findOwnCompanyOrders(
  payload: Payload,
  site: CommerceSite,
  user: TypedUser,
  id?: number,
): Promise<OwnCompanyOrder[]> {
  const { docs } = await payload.find({
    collection: "company-orders",
    // Managers may read everybody's: these pages show their own.
    where: {
      and: [
        { tenant: { equals: site.tenantId } },
        { buyer: { equals: user.id } },
        ...(id === undefined ? [] : [{ id: { equals: id } }]),
      ],
    },
    sort: "-id",
    limit: MAX_OWN_ORDERS,
    depth: 0,
    user,
    overrideAccess: false,
  });
  if (docs.length === 0) {
    return [];
  }
  // Sessions are public: read as a visitor, whatever the person's role.
  const sessions = await payload.find({
    collection: "public-sessions",
    where: { id: { in: docs.map(({ session }) => session) } },
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return docs.map((order) =>
    toView(
      order,
      sessions.docs.find(({ id: sessionId }) => sessionId === order.session),
    ),
  );
}

function toView(order: CompanyOrder, session: PublicSession | undefined): OwnCompanyOrder {
  return {
    id: order.id,
    status: order.status,
    paymentMethod: order.paymentMethod,
    transfer:
      order.dueOn && order.heldUntil
        ? {
            dueOn: parisDay(new Date(order.dueOn)),
            heldUntil: parisDay(new Date(order.heldUntil)),
          }
        : null,
    purchaseOrderNumber: order.purchaseOrderNumber ?? null,
    payableUntil:
      order.status === "pending_payment" && order.paymentMethod === "card"
        ? payableUntil(new Date(order.createdAt))
        : null,
    trainingTitle: order.trainingTitle,
    session:
      session === undefined
        ? null
        : {
            startsAt: new Date(session.startsAt),
            endsAt: new Date(session.endsAt),
            location: session.location,
            cancelled: session.status === "cancelled",
          },
    seats: order.seats,
    unitPriceCents: order.unitPriceCents,
    totalCents: order.totalCents,
    reduction:
      order.reductionKind && order.reductionLabel && order.reductionUnitCents
        ? {
            kind: order.reductionKind,
            label: order.reductionLabel,
            unitCents: order.reductionUnitCents,
            code: order.reductionCode ?? null,
          }
        : null,
    vatNote: order.vatNote,
    paidAt: typeof order.paidAt === "string" ? new Date(order.paidAt) : null,
    reference: order.orderReference,
    companyName: order.companyName ?? null,
    siren: order.siren ?? null,
    billingAddress: order.billingAddress ?? null,
    contactName: order.contactName ?? null,
    participants: (order.participants ?? []).map(({ name, email }) => ({ name, email })),
  };
}

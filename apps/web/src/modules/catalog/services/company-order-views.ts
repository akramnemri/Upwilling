import type { Payload, TypedUser } from "payload";

import type { CompanyOrder, PublicSession } from "../../../payload-types";
import { findLegalSettings, type CommerceSite } from "../../commerce/server";
import { companyPrice } from "../company-orders/amounts";
import {
  payableUntil,
  type CompanyOrderStatus,
  type Participant,
} from "../company-orders/definitions";
import { toTrainingPrice } from "../price";
import { countFreeSeats } from "./public-sessions";

/** What the pages of the company orders show (Task 7.1). Never cached: it is personal, about money, or about seats. */

export type OrderableSession = {
  readonly sessionId: number;
  readonly trainingTitle: string;
  readonly trainingSlug: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly location: string;
  readonly seatsLeft: number;
  /** Null when these seats are not sold online. */
  readonly price: { readonly unitPriceCents: number; readonly vatNote: string } | null;
};

/** A session one may order seats in, read as a visitor. `null` when there is none. A snapshot: `startCompanyOrder` decides. */
export async function findOrderableSession(
  payload: Payload,
  site: CommerceSite,
  sessionId: number,
  now: Date = new Date(),
): Promise<OrderableSession | null> {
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
  if (training === undefined) {
    return null;
  }
  const [free, legal] = await Promise.all([
    countFreeSeats(payload, [session]),
    findLegalSettings(payload, site),
  ]);
  return {
    sessionId: session.id,
    trainingTitle: training.title,
    trainingSlug: training.slug,
    startsAt: new Date(session.startsAt),
    endsAt: new Date(session.endsAt),
    location: session.location,
    seatsLeft: free.get(session.id) ?? 0,
    price: companyPrice(toTrainingPrice(training), 1, legal),
  };
}

export type OwnCompanyOrder = {
  readonly id: number;
  readonly status: CompanyOrderStatus;
  /** Until when it can be paid: null unless it waits for a payment. May be past, until the webhook or the deadline closes it. */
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
    payableUntil:
      order.status === "pending_payment" ? payableUntil(new Date(order.createdAt)) : null,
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

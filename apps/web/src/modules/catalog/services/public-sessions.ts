import type { Payload, TypedUser } from "payload";

import { getPayloadClient } from "../../../lib/payload-client";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import {
  ACTIVE,
  isPendingPayment,
  SEAT_TAKEN,
  type ReservationStatus,
  type SessionStatus,
} from "../sessions/definitions";

/**
 * What the pages show about sessions and reservations (Task 6.2). Never cached: the number of seats left changes with
 * every reservation. It is a snapshot all the same; only `seats.ts` decides who gets a seat.
 */

export type SessionCard = {
  readonly id: number;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly location: string;
  /** 0 when full, or when a waitlist exists. */
  readonly seatsLeft: number;
};

// A training rarely has more than a few planned sessions; the bound keeps the page and the query finite.
const MAX_SESSIONS_PER_TRAINING = 20;

/** Open sessions that have not started, soonest first. */
export async function findUpcomingSessions(
  tenant: TenantSlug,
  trainingSlug: string,
  now: Date = new Date(),
): Promise<SessionCard[]> {
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  const { docs } = await payload.find({
    collection: "public-sessions",
    where: {
      and: [
        { tenant: { equals: tenantId } },
        { "training.slug": { equals: trainingSlug } },
        { status: { equals: "open" } },
        { startsAt: { greater_than: now.toISOString() } },
      ],
    },
    sort: ["startsAt", "id"],
    limit: MAX_SESSIONS_PER_TRAINING,
    depth: 0,
    overrideAccess: false,
  });
  if (docs.length === 0) {
    return [];
  }
  const free = await countFreeSeats(payload, docs);
  return docs.map((session) => ({
    id: session.id,
    startsAt: new Date(session.startsAt),
    endsAt: new Date(session.endsAt),
    location: session.location,
    seatsLeft: free.get(session.id) ?? 0,
  }));
}

/**
 * Seats a visitor could take now, per session: 0 when full, or while anybody waits. As the system: visitors may not read
 * reservations, and only a number per session leaves this function.
 */
export async function countFreeSeats(
  payload: Payload,
  sessions: readonly { id: number; capacity: number }[],
): Promise<Map<number, number>> {
  const reservations = await payload.find({
    collection: "seat-reservations",
    where: {
      and: [{ session: { in: sessions.map(({ id }) => id) } }, { status: { in: [...ACTIVE] } }],
    },
    select: { session: true, status: true },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return new Map(
    sessions.map(({ id, capacity }) => {
      const active = reservations.docs.filter(({ session }) => session === id);
      const waiting = active.some(({ status }) => status === "waitlisted");
      const taken = active.filter(({ status }) =>
        (SEAT_TAKEN as readonly ReservationStatus[]).includes(status),
      ).length;
      return [id, waiting ? 0 : Math.max(0, capacity - taken)];
    }),
  );
}

export type OwnReservation = {
  readonly id: number;
  readonly status: ReservationStatus;
  /** Set while a payment is awaited. */
  readonly expiresAt: Date | null;
  readonly sessionStatus: SessionStatus;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly location: string;
  /** Null when the training is no longer published. */
  readonly training: { readonly title: string; readonly slug: string } | null;
};

const MAX_OWN_RESERVATIONS = 50;

/** The person's own reservations, latest first. */
export async function findOwnReservations(user: TypedUser): Promise<OwnReservation[]> {
  const payload = await getPayloadClient();
  const { docs } = await payload.find({
    collection: "seat-reservations",
    // Managers may read everybody's: this page shows their own.
    where: { participant: { equals: user.id } },
    sort: "-id",
    limit: MAX_OWN_RESERVATIONS,
    depth: 0,
    user,
    overrideAccess: false,
  });
  if (docs.length === 0) {
    return [];
  }
  // Sessions and trainings are public: read as a visitor, whatever the person's role.
  const sessions = await payload.find({
    collection: "public-sessions",
    where: { id: { in: docs.map(({ session }) => session) } },
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  const trainings = await payload.find({
    collection: "trainings",
    where: { id: { in: sessions.docs.map(({ training }) => training) } },
    select: { title: true, slug: true },
    draft: false,
    depth: 0,
    pagination: false,
    overrideAccess: false,
  });
  return docs.flatMap((reservation) => {
    const session = sessions.docs.find(({ id }) => id === reservation.session);
    if (session === undefined) {
      return [];
    }
    const training = trainings.docs.find(({ id }) => id === session.training);
    const { status, expiresAt } = reservation;
    return [
      {
        id: reservation.id,
        status,
        expiresAt:
          isPendingPayment(status) && typeof expiresAt === "string" ? new Date(expiresAt) : null,
        sessionStatus: session.status,
        startsAt: new Date(session.startsAt),
        endsAt: new Date(session.endsAt),
        location: session.location,
        training: training === undefined ? null : { title: training.title, slug: training.slug },
      },
    ];
  });
}

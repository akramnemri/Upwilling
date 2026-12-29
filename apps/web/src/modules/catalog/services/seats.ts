import { sql } from "@payloadcms/db-postgres";
import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
  type TypedUser,
  type Where,
} from "payload";

import type { PublicSession, SeatReservation } from "../../../payload-types";
import {
  ACTIVE,
  canMove,
  HOLD_MS,
  isPendingPayment,
  OFFER_MS,
  PENDING_PAYMENT,
  pendingUntil,
  SEAT_TAKEN,
  type ReservationStatus,
} from "../sessions/definitions";
import { queueSeatNotification, type SeatMessage } from "../tasks/queue-seat-notification";
import { cancelOrdersOfSession, closeOverdueCompanyOrders } from "./company-order-state";

/**
 * Seats and waitlist of a public session (Task 6.2; AC-05, AC-06).
 *
 * One rule keeps this correct under concurrency: whatever changes the seats of a session first locks that session's
 * row (`lockSession`), in the same transaction. Operations on one session therefore run one after the other, whatever
 * the container, and each counts the seats the previous one left. Different sessions never wait for each other.
 * Every call inside passes `req`: one without it would run outside the transaction, on a second connection.
 *
 * These functions act as the system (`overrideAccess: true`): nobody may write a reservation through the API. The ones
 * called for a person take that person as an argument and only touch their own reservation. Emails are queued in the
 * same transaction, so a rolled-back change never sends one.
 */

/** For code already in a transaction (collection hooks, the payment events of M7). */
export async function lockSession(
  req: PayloadRequest,
  sessionId: number,
): Promise<PublicSession | null> {
  const transactionId = await req.transactionID;
  const transactions = (
    req.payload.db as unknown as {
      sessions?: Record<
        string,
        { db: { execute: (query: ReturnType<typeof sql>) => Promise<unknown> } } | undefined
      >;
    }
  ).sessions;
  const transaction =
    transactionId === undefined ? undefined : transactions?.[String(transactionId)];
  if (transaction === undefined) {
    throw new Error("seats can only change inside a database transaction");
  }
  await transaction.db.execute(
    sql`SELECT "id" FROM "public_sessions" WHERE "id" = ${sessionId} FOR UPDATE`,
  );
  // Read after the lock is granted: what the previous operation committed.
  return req.payload.findByID({
    collection: "public-sessions",
    id: sessionId,
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
    req,
  });
}

async function inTransaction<Result>(
  payload: Payload,
  work: (req: PayloadRequest) => Promise<Result>,
): Promise<Result> {
  const req = await createLocalReq({}, payload);
  const shouldCommit = await initTransaction(req);
  try {
    const result = await work(req);
    if (shouldCommit) {
      await commitTransaction(req);
    }
    return result;
  } catch (error) {
    await killTransaction(req);
    throw error;
  }
}

const idOf = (relation: number | { id: number } | null | undefined): number | null =>
  typeof relation === "object" && relation !== null ? relation.id : (relation ?? null);

function isOpen(session: PublicSession, now: Date): boolean {
  return session.status === "open" && new Date(session.startsAt) > now;
}

export async function countTakenSeats(req: PayloadRequest, sessionId: number): Promise<number> {
  const { totalDocs } = await req.payload.count({
    collection: "seat-reservations",
    where: { and: [{ session: { equals: sessionId } }, { status: { in: [...SEAT_TAKEN] } }] },
    overrideAccess: true,
    req,
  });
  return totalDocs;
}

/** Oldest first: ids grow in the order the reservations were made, since the session is locked meanwhile. */
async function findReservations(
  req: PayloadRequest,
  sessionId: number,
  condition: Where,
  limit = 0,
): Promise<SeatReservation[]> {
  const { docs } = await req.payload.find({
    collection: "seat-reservations",
    where: { and: [{ session: { equals: sessionId } }, condition] },
    sort: "id",
    limit,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  });
  return docs;
}

/** The only way a reservation changes state. */
async function move(
  req: PayloadRequest,
  reservation: SeatReservation,
  to: ReservationStatus,
  { expiresAt = null, message }: { expiresAt?: Date | null; message?: SeatMessage } = {},
): Promise<void> {
  if (!canMove(reservation.status, to)) {
    throw new Error(`reservation ${reservation.id} cannot go from ${reservation.status} to ${to}`);
  }
  await req.payload.update({
    collection: "seat-reservations",
    id: reservation.id,
    data: { status: to, expiresAt: expiresAt?.toISOString() ?? null },
    depth: 0,
    overrideAccess: true,
    req,
  });
  // A company's seat has no account to write to: the buyer hears about the order as a whole (company-order-state.ts).
  if (message !== undefined && idOf(reservation.companyOrder) === null) {
    await queueSeatNotification(req, reservation.id, message);
  }
}

/**
 * Brings a locked session up to date: seats kept past their deadline are freed, then free seats go to the waitlist in
 * order. Once the session has started, no seat waits for a payment, whatever its deadline: the session may have been brought
 * forward since. Everything that touches a session ends or starts here, so a free seat and somebody waiting never coexist.
 * Returns how many reservations expired.
 */
export async function settleSession(
  req: PayloadRequest,
  session: PublicSession,
  now: Date,
): Promise<number> {
  const overdue = await findReservations(req, session.id, {
    and: [
      { status: { in: [...PENDING_PAYMENT] } },
      ...(new Date(session.startsAt) <= now
        ? []
        : [{ expiresAt: { less_than_equal: now.toISOString() } }]),
    ],
  });
  for (const reservation of overdue) {
    await move(req, reservation, "expired", { message: "expired" });
  }
  await closeOverdueCompanyOrders(
    req,
    new Set(overdue.map(({ companyOrder }) => idOf(companyOrder)).filter((id) => id !== null)),
  );

  if (isOpen(session, now)) {
    const free = session.capacity - (await countTakenSeats(req, session.id));
    if (free > 0) {
      const next = await findReservations(
        req,
        session.id,
        // Somebody whose account was deleted cannot be offered anything.
        { and: [{ status: { equals: "waitlisted" } }, { participant: { exists: true } }] },
        free,
      );
      const expiresAt = pendingUntil(OFFER_MS, new Date(session.startsAt), now);
      for (const reservation of next) {
        await move(req, reservation, "offered", { expiresAt, message: "offered" });
      }
    }
  }
  return overdue.length;
}

/** Locks a session that still takes reservations, and brings it up to date. `null`: it is closed. */
export async function lockOpenSession(
  req: PayloadRequest,
  sessionId: number,
  now: Date,
): Promise<PublicSession | null> {
  const session = await lockSession(req, sessionId);
  if (session === null || !isOpen(session, now) || !(await isTrainingPublished(req, session))) {
    return null;
  }
  await settleSession(req, session, now);
  return session;
}

export type ReserveResult =
  | { ok: true; status: ReservationStatus; alreadyReserved: boolean }
  | { ok: false; reason: "closed" };

/**
 * Keeps a seat for the person until the payment deadline or, when the session is full, puts them last on the waitlist.
 * Asking again (a double click, two tabs) changes nothing.
 */
export async function reserveSessionSeat(
  payload: Payload,
  user: Pick<TypedUser, "id">,
  sessionId: number,
  now: Date = new Date(),
): Promise<ReserveResult> {
  return inTransaction(payload, async (req) => {
    const session = await lockOpenSession(req, sessionId, now);
    if (session === null) {
      return { ok: false, reason: "closed" };
    }

    const [existing] = await findReservations(
      req,
      sessionId,
      { and: [{ participant: { equals: user.id } }, { status: { in: [...ACTIVE] } }] },
      1,
    );
    if (existing !== undefined) {
      return { ok: true, status: existing.status, alreadyReserved: true };
    }

    const status =
      (await countTakenSeats(req, sessionId)) < session.capacity ? "held" : "waitlisted";
    const reservation = await payload.create({
      collection: "seat-reservations",
      data: {
        session: sessionId,
        participant: user.id,
        status,
        expiresAt:
          status === "held"
            ? pendingUntil(HOLD_MS, new Date(session.startsAt), now).toISOString()
            : null,
        tenant: session.tenant ?? null,
      },
      depth: 0,
      overrideAccess: true,
      req,
    });
    await queueSeatNotification(req, reservation.id, status);
    return { ok: true, status, alreadyReserved: false };
  });
}

async function isTrainingPublished(req: PayloadRequest, session: PublicSession): Promise<boolean> {
  const { totalDocs } = await req.payload.count({
    collection: "trainings",
    where: {
      and: [{ id: { equals: idOf(session.training) } }, { _status: { equals: "published" } }],
    },
    overrideAccess: true,
    req,
  });
  return totalDocs > 0;
}

/** Locks the session of a reservation, then reads the reservation again: it may have changed meanwhile. */
async function lockReservation(
  req: PayloadRequest,
  reservationId: number,
): Promise<{ session: PublicSession; reservation: SeatReservation } | null> {
  const read = () =>
    req.payload.findByID({
      collection: "seat-reservations",
      id: reservationId,
      depth: 0,
      disableErrors: true,
      overrideAccess: true,
      req,
    });
  const sessionId = idOf((await read())?.session);
  const session = sessionId === null ? null : await lockSession(req, sessionId);
  const reservation = session === null ? null : await read();
  return session === null || reservation === null ? null : { session, reservation };
}

export type CancelResult = { ok: true } | { ok: false; reason: "notFound" | "confirmed" };

/**
 * The participant gives up their seat or their place on the waitlist; the next person is offered the seat at once. A
 * paid seat is not cancelled here: that involves a refund (M7).
 */
export async function cancelOwnReservation(
  payload: Payload,
  user: Pick<TypedUser, "id">,
  reservationId: number,
  now: Date = new Date(),
): Promise<CancelResult> {
  return inTransaction(payload, async (req) => {
    const locked = await lockReservation(req, reservationId);
    if (locked === null || idOf(locked.reservation.participant) !== user.id) {
      return { ok: false, reason: "notFound" };
    }
    const { session, reservation } = locked;
    if (reservation.status === "confirmed") {
      return { ok: false, reason: "confirmed" };
    }
    // Already cancelled or expired: what the person wanted is done.
    if (canMove(reservation.status, "released")) {
      await move(req, reservation, "released");
      await settleSession(req, session, now);
    }
    return { ok: true };
  });
}

export type ConfirmResult = { ok: true } | { ok: false; reason: "notFound" | "expired" };

/**
 * For M7: the payment arrived. Runs in the caller's transaction, so the order and the seat change together. Safe to
 * call twice. `expired` means the seat may already belong to somebody else: the caller decides about the money.
 */
export async function confirmReservation(
  req: PayloadRequest,
  reservationId: number,
  now: Date = new Date(),
): Promise<ConfirmResult> {
  const locked = await lockReservation(req, reservationId);
  if (locked === null) {
    return { ok: false, reason: "notFound" };
  }
  const { status, expiresAt } = locked.reservation;
  if (status === "confirmed") {
    return { ok: true };
  }
  const inTime = typeof expiresAt === "string" && new Date(expiresAt) > now;
  if (!isPendingPayment(status) || !inTime) {
    return { ok: false, reason: "expired" };
  }
  await move(req, locked.reservation, "confirmed");
  return { ok: true };
}

/**
 * Holds one seat per participant of a company order (Task 7.1), under the usual deadline or, for a transfer, a later one.
 * The caller locked the session with `lockOpenSession` and counted the free seats: a settled session has none while anybody
 * waits, so nobody is overtaken.
 */
export async function holdCompanySeats(
  req: PayloadRequest,
  session: PublicSession,
  { companyOrderId, seats, until }: { companyOrderId: number; seats: number; until?: Date },
  now: Date,
): Promise<void> {
  const deadline = until ?? pendingUntil(HOLD_MS, new Date(session.startsAt), now);
  const expiresAt = deadline.toISOString();
  for (let seat = 0; seat < seats; seat += 1) {
    await req.payload.create({
      collection: "seat-reservations",
      data: {
        session: session.id,
        companyOrder: companyOrderId,
        status: "held",
        expiresAt,
        tenant: session.tenant ?? null,
      },
      depth: 0,
      overrideAccess: true,
      req,
    });
  }
}

/**
 * The company paid: confirms all its seats, or none when any was lost (the company bought a group, not a part of it). Same
 * rule of time as `confirmReservation`. The session is locked by the caller, who decides about the money.
 */
export async function confirmCompanySeats(
  req: PayloadRequest,
  sessionId: number,
  { companyOrderId, seats }: { companyOrderId: number; seats: number },
  now: Date,
): Promise<boolean> {
  const held = await findReservations(req, sessionId, {
    and: [
      { companyOrder: { equals: companyOrderId } },
      { status: { equals: "held" } },
      { expiresAt: { greater_than: now.toISOString() } },
    ],
  });
  if (held.length !== seats) {
    return false;
  }
  for (const reservation of held) {
    await move(req, reservation, "confirmed");
  }
  return true;
}

/** Frees the seats a company order still holds, for the waitlist first. The caller locked the session. */
export async function releaseCompanySeats(
  req: PayloadRequest,
  session: PublicSession,
  companyOrderId: number,
  now: Date,
): Promise<void> {
  for (const reservation of await findReservations(req, session.id, {
    and: [{ companyOrder: { equals: companyOrderId } }, { status: { in: [...PENDING_PAYMENT] } }],
  })) {
    await move(req, reservation, "released");
  }
  await settleSession(req, session, now);
}

/** The academy cancelled a (locked) session: everybody is released and told. */
export async function releaseEverybody(req: PayloadRequest, sessionId: number): Promise<void> {
  for (const reservation of await findReservations(req, sessionId, {
    status: { in: [...ACTIVE] },
  })) {
    await move(req, reservation, "released", { message: "sessionCancelled" });
  }
  await cancelOrdersOfSession(req, sessionId);
}

/**
 * Worker, every minute: frees the seats kept past their deadline and offers them to the waitlist. One transaction per
 * session, so a failure on one does not hold back the others. Returns how many reservations expired.
 */
export async function expireOverdueReservations(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const { docs } = await payload.find({
    collection: "seat-reservations",
    where: {
      and: [
        { status: { in: [...PENDING_PAYMENT] } },
        {
          or: [
            { expiresAt: { less_than_equal: now.toISOString() } },
            { "session.startsAt": { less_than_equal: now.toISOString() } },
          ],
        },
      ],
    },
    select: { session: true },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  const sessionIds = new Set(docs.map((doc) => idOf(doc.session)).filter((id) => id !== null));
  let expired = 0;
  const failures: unknown[] = [];
  for (const sessionId of sessionIds) {
    try {
      expired += await inTransaction(payload, async (req) => {
        const session = await lockSession(req, sessionId);
        return session === null ? 0 : settleSession(req, session, now);
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `${failures.length} sessions could not be settled`, {
      cause: failures[0],
    });
  }
  return expired;
}

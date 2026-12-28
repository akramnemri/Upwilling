import { createLocalReq, getPayload, type Payload } from "payload";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_SESSION_TRAINING, SEED_TRAININGS } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_STAFF, seed } from "../../scripts/seed-data";
import { findOwnReservations, findUpcomingSessions } from "../../src/modules/catalog/server";
import {
  cancelOwnReservation,
  confirmReservation,
  expireOverdueReservations,
  reserveSessionSeat,
} from "../../src/modules/catalog/services/seats";
import {
  HOLD_MS,
  OFFER_MS,
  type ReservationStatus,
} from "../../src/modules/catalog/sessions/definitions";
import config from "../../src/payload.config";
import type { PublicSession, User } from "../../src/payload-types";

// Public sessions, seats and waitlist (Task 6.2; AC-05, AC-06), on a real PostgreSQL: the point is what happens when
// many people act at once. Accounts are synthetic; no email leaves (`sendEmail` is replaced where it matters).
type ActingUser = User & { collection: "users" };

const PEOPLE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

let payload: Payload;
let academyId: number;
let trainingId: number;
let superAdmin: ActingUser;
let manager: ActingUser;
let volunteer: ActingUser;
const people: ActingUser[] = [];

async function actingUser(email: string): Promise<ActingUser> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  if (docs[0] === undefined) {
    throw new Error(`user ${email} is missing`);
  }
  return { ...docs[0], collection: "users" };
}

const person = (index: number): ActingUser => {
  const found = people[index];
  if (found === undefined) {
    throw new Error(`no person ${index}`);
  }
  return found;
};

const sessionData = (changes: Partial<PublicSession> = {}) => {
  const startsAt = Date.now() + 30 * DAY_MS;
  return {
    training: trainingId,
    status: "open" as const,
    startsAt: new Date(startsAt).toISOString(),
    startsAt_tz: "Europe/Paris" as const,
    endsAt: new Date(startsAt + 8 * 60 * 60 * 1000).toISOString(),
    endsAt_tz: "Europe/Paris" as const,
    location: "Salle de test",
    capacity: 1,
    tenant: academyId,
    ...changes,
  };
};

const createSession = (changes: Partial<PublicSession> = {}) =>
  payload.create({
    collection: "public-sessions",
    data: sessionData(changes),
    depth: 0,
    overrideAccess: true,
  });

const editSession = (id: number, data: Partial<PublicSession>, user: ActingUser = manager) =>
  payload.update({
    collection: "public-sessions",
    id,
    data,
    depth: 0,
    user,
    overrideAccess: false,
  });

async function reservations(sessionId: number) {
  const { docs } = await payload.find({
    collection: "seat-reservations",
    where: { session: { equals: sessionId } },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs;
}

const statuses = async (sessionId: number) =>
  (await reservations(sessionId)).map(({ status }) => status);

async function count(sessionId: number, status: ReservationStatus): Promise<number> {
  return (await statuses(sessionId)).filter((value) => value === status).length;
}

async function reservationOf(sessionId: number, user: ActingUser) {
  const found = (await reservations(sessionId)).findLast(
    ({ participant }) => participant === user.id,
  );
  if (found === undefined) {
    throw new Error("no reservation");
  }
  return found;
}

const jobs = async () =>
  (
    await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "seatNotification" } },
      sort: "createdAt",
      depth: 0,
      pagination: false,
      overrideAccess: true,
      showHiddenFields: true,
    })
  ).docs;

const clearJobs = () =>
  payload.db.deleteMany({ collection: "payload-jobs", where: { id: { exists: true } } });

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const { docs } = await payload.find({
    collection: "trainings",
    where: { slug: { equals: SEED_SESSION_TRAINING } },
    depth: 0,
    overrideAccess: true,
  });
  const training = docs[0];
  if (training === undefined || typeof training.tenant !== "number") {
    throw new Error("the seeded training is missing");
  }
  trainingId = training.id;
  academyId = training.tenant;
  superAdmin = await actingUser(SEED_ADMIN.email);
  manager = await actingUser(SEED_STAFF.upwilling.email);
  volunteer = await actingUser(SEED_STAFF.careerboost.email);
  for (let index = 0; index < PEOPLE; index += 1) {
    // Written directly: hashing fifty passwords nobody will type would take most of the test's time.
    const user: unknown = await payload.db.create({
      collection: "users",
      data: { email: `participant-${index}@example.test`, _verified: true },
    });
    people.push({ ...(user as User), collection: "users" });
  }
}, 120_000);

beforeEach(clearJobs);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await payload.destroy();
});

describe("reserving a seat", () => {
  // Three seats as well: only ten transactions run at a time (the connection pool), so with ten seats alone the test
  // would pass even without the lock.
  it.each([10, 3])(
    "50 people at once for %i seats: exactly that many held, the others on the waitlist",
    async (capacity) => {
      const { id } = await createSession({ capacity });
      const results = await Promise.all(
        people.map((user) => reserveSessionSeat(payload, user, id)),
      );

      expect(results.every(({ ok }) => ok)).toBe(true);
      expect(await count(id, "held")).toBe(capacity);
      expect(await count(id, "waitlisted")).toBe(PEOPLE - capacity);
      expect(new Set((await reservations(id)).map(({ participant }) => participant)).size).toBe(
        PEOPLE,
      );
      // The first in the database got the seats: nobody overtook anybody.
      expect((await statuses(id)).slice(0, capacity)).toEqual(Array(capacity).fill("held"));
      expect(await jobs()).toHaveLength(PEOPLE);
    },
    60_000,
  );

  it("the same person clicking ten times at once gets one seat", async () => {
    const { id } = await createSession({ capacity: 10 });
    const results = await Promise.all(
      Array.from({ length: 10 }, () => reserveSessionSeat(payload, person(0), id)),
    );
    expect(results.filter((result) => result.ok && !result.alreadyReserved)).toHaveLength(1);
    expect(await statuses(id)).toEqual(["held"]);
    expect(await jobs()).toHaveLength(1);
  });

  it("the database itself refuses a second active reservation for one person", async () => {
    const { id } = await createSession({ capacity: 10 });
    await reserveSessionSeat(payload, person(0), id);
    await expect(
      payload.create({
        collection: "seat-reservations",
        data: { session: id, participant: person(0).id, status: "waitlisted", tenant: academyId },
        overrideAccess: true,
      }),
    ).rejects.toThrow();
  });

  it("holds the seat for the payment delay, never past the start", async () => {
    const now = new Date();
    const far = await createSession();
    const soon = await createSession({
      startsAt: new Date(now.getTime() + 60_000).toISOString(),
    });
    for (const { id } of [far, soon]) {
      await reserveSessionSeat(payload, person(0), id, now);
    }
    const [farHold] = await reservations(far.id);
    const [soonHold] = await reservations(soon.id);
    expect(farHold?.expiresAt).toBe(new Date(now.getTime() + HOLD_MS).toISOString());
    expect(soonHold?.expiresAt).toBe(soon.startsAt);
  });

  it("is refused for a session that is a draft, cancelled, started, unknown or of a hidden training", async () => {
    const draft = await payload.find({
      collection: "trainings",
      where: {
        slug: { equals: SEED_TRAININGS.find(({ status }) => status === "draft")?.slug ?? "" },
      },
      depth: 0,
      overrideAccess: true,
    });
    const closed = [
      await createSession({ status: "draft" }),
      await createSession({ status: "cancelled" }),
      await createSession({ startsAt: new Date(Date.now() - 60_000).toISOString() }),
      await createSession({ training: draft.docs[0]?.id ?? Number.NaN }),
      { id: 2_000_000_000 },
    ];
    for (const { id } of closed) {
      expect(await reserveSessionSeat(payload, person(0), id)).toEqual({
        ok: false,
        reason: "closed",
      });
      expect(await reservations(id)).toEqual([]);
    }
  });
});

describe("cancelling", () => {
  it("offers the seat to the first person waiting, then the second, with a fresh delay", async () => {
    const { id } = await createSession();
    for (const index of [0, 1, 2]) {
      await reserveSessionSeat(payload, person(index), id);
    }
    expect(await statuses(id)).toEqual(["held", "waitlisted", "waitlisted"]);

    const now = new Date();
    const first = await reservationOf(id, person(0));
    expect(await cancelOwnReservation(payload, person(0), first.id, now)).toEqual({ ok: true });
    expect(await statuses(id)).toEqual(["released", "offered", "waitlisted"]);
    const second = await reservationOf(id, person(1));
    expect(second.expiresAt).toBe(new Date(now.getTime() + OFFER_MS).toISOString());

    await cancelOwnReservation(payload, person(1), second.id);
    expect(await statuses(id)).toEqual(["released", "released", "offered"]);
  });

  it("many cancellations and reservations at once never overbook nor leave a seat empty", async () => {
    const { id } = await createSession({ capacity: 5 });
    for (let index = 0; index < 10; index += 1) {
      await reserveSessionSeat(payload, person(index), id);
    }
    const held = (await reservations(id)).slice(0, 5);
    await Promise.all([
      ...held.map((reservation, index) =>
        cancelOwnReservation(payload, person(index), reservation.id),
      ),
      ...people.slice(10, 30).map((user) => reserveSessionSeat(payload, user, id)),
    ]);
    // The five who waited have the five seats; the newcomers wait behind them.
    expect((await statuses(id)).slice(5, 10)).toEqual(Array(5).fill("offered"));
    expect(await count(id, "held")).toBe(0);
    expect(await count(id, "waitlisted")).toBe(20);
  }, 60_000);

  it("leaves other people's reservations alone, and paid ones", async () => {
    const { id } = await createSession();
    await reserveSessionSeat(payload, person(0), id);
    const reservation = await reservationOf(id, person(0));
    expect(await cancelOwnReservation(payload, person(1), reservation.id)).toEqual({
      ok: false,
      reason: "notFound",
    });
    const req = await createLocalReq({}, payload);
    await expect(confirmReservation(req, reservation.id)).rejects.toThrow("transaction");
    expect(await statuses(id)).toEqual(["held"]);

    await inTransaction((tx) => confirmReservation(tx, reservation.id));
    expect(await cancelOwnReservation(payload, person(0), reservation.id)).toEqual({
      ok: false,
      reason: "confirmed",
    });
  });
});

/** As the payment events of M7 will: a transaction of the caller's own. */
async function inTransaction<Result>(
  work: (req: Awaited<ReturnType<typeof createLocalReq>>) => Promise<Result>,
): Promise<Result> {
  const { commitTransaction, initTransaction } = await import("payload");
  const req = await createLocalReq({}, payload);
  await initTransaction(req);
  const result = await work(req);
  await commitTransaction(req);
  return result;
}

describe("expiry", () => {
  const late = () => new Date(Date.now() + HOLD_MS + 60_000);

  it("frees an unpaid seat and offers it to the waitlist, once", async () => {
    const { id } = await createSession();
    await reserveSessionSeat(payload, person(0), id);
    await reserveSessionSeat(payload, person(1), id);

    await expireOverdueReservations(payload);
    expect(await statuses(id)).toEqual(["held", "waitlisted"]);

    // Two passes at the same moment (a worker being replaced): the second finds nothing left to do.
    const now = late();
    await Promise.all([
      expireOverdueReservations(payload, now),
      expireOverdueReservations(payload, now),
    ]);
    expect(await statuses(id)).toEqual(["expired", "offered"]);
    // The pass also settles the sessions of the other tests: look at this one's emails only.
    const offered = await reservationOf(id, person(1));
    const emails = (await jobs()).filter(
      ({ input }) => (input as { reservationId: number }).reservationId === offered.id,
    );
    expect(emails.map(({ input }) => (input as { message: string }).message)).toEqual([
      "waitlisted",
      "offered",
    ]);
  });

  it("does not wait for the worker: reserving settles the session first", async () => {
    const { id } = await createSession();
    await reserveSessionSeat(payload, person(0), id);
    await reserveSessionSeat(payload, person(1), id);
    // The newcomer does not take the seat that person 1 was waiting for.
    const result = await reserveSessionSeat(payload, person(2), id, late());
    expect(result).toMatchObject({ ok: true, status: "waitlisted" });
    expect(await statuses(id)).toEqual(["expired", "offered", "waitlisted"]);
  });

  it("a paid seat never expires; a payment that comes too late is reported", async () => {
    const { id } = await createSession({ capacity: 2 });
    await reserveSessionSeat(payload, person(0), id);
    await reserveSessionSeat(payload, person(1), id);
    const paid = await reservationOf(id, person(0));
    const unpaid = await reservationOf(id, person(1));
    expect(await inTransaction((req) => confirmReservation(req, paid.id))).toEqual({ ok: true });
    // The same payment event delivered twice.
    expect(await inTransaction((req) => confirmReservation(req, paid.id))).toEqual({ ok: true });

    expect(await inTransaction((req) => confirmReservation(req, unpaid.id, late()))).toEqual({
      ok: false,
      reason: "expired",
    });
    await expireOverdueReservations(payload, late());
    expect(await statuses(id)).toEqual(["confirmed", "expired"]);
  });

  it("offers nothing once the session has started", async () => {
    const start = Date.now() + 60_000;
    const { id } = await createSession({ startsAt: new Date(start).toISOString() });
    await reserveSessionSeat(payload, person(0), id);
    await reserveSessionSeat(payload, person(1), id);
    await expireOverdueReservations(payload, new Date(start + 1000));
    expect(await statuses(id)).toEqual(["expired", "waitlisted"]);
  });
});

describe("the academy's edits", () => {
  it("added seats go to the waitlist in order; seats taken cannot be removed", async () => {
    const { id } = await createSession();
    for (const index of [0, 1, 2, 3]) {
      await reserveSessionSeat(payload, person(index), id);
    }
    await editSession(id, { capacity: 3 });
    expect(await statuses(id)).toEqual(["held", "offered", "offered", "waitlisted"]);
    await expect(editSession(id, { capacity: 2 })).rejects.toMatchObject({
      data: { errors: [{ path: "capacity" }] },
    });
    await expect(editSession(id, { status: "draft" })).rejects.toMatchObject({
      data: { errors: [{ path: "status" }] },
    });
  });

  it("cancelling a session releases everybody and cannot be undone", async () => {
    const { id } = await createSession();
    await reserveSessionSeat(payload, person(0), id);
    await reserveSessionSeat(payload, person(1), id);
    await clearJobs();
    await editSession(id, { status: "cancelled" });
    expect(await statuses(id)).toEqual(["released", "released"]);
    const released = await reservations(id);
    expect((await jobs()).map(({ input }) => input)).toEqual(
      released.map((reservation) => ({
        reservationId: reservation.id,
        message: "sessionCancelled",
      })),
    );
    await expect(editSession(id, { status: "open" })).rejects.toMatchObject({
      data: { errors: [{ path: "status" }] },
    });
  });

  it("keeps a session with reservations, a training with sessions, and the session's training", async () => {
    const { id } = await createSession();
    await reserveSessionSeat(payload, person(0), id);
    await expect(
      payload.delete({
        collection: "public-sessions",
        id,
        user: manager,
        overrideAccess: false,
      }),
    ).rejects.toThrow("a des réservations");
    await expect(
      payload.delete({
        collection: "trainings",
        id: trainingId,
        user: manager,
        overrideAccess: false,
      }),
    ).rejects.toThrow("a des sessions");
    const other = await payload.find({
      collection: "trainings",
      where: { id: { not_equals: trainingId } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    });
    const edited = await editSession(id, { training: other.docs[0]?.id ?? 0 });
    expect(edited.training).toBe(trainingId);
  });

  it("refuses an end before the start and a capacity that is not a whole number of seats", async () => {
    const start = new Date(Date.now() + DAY_MS).toISOString();
    await expect(createSession({ startsAt: start, endsAt: start })).rejects.toThrow();
    for (const capacity of [0, 1.5, 501]) {
      await expect(createSession({ capacity })).rejects.toThrow();
    }
  });
});

describe("who sees what", () => {
  const read = (user?: ActingUser) =>
    payload.find({
      collection: "seat-reservations",
      depth: 0,
      pagination: false,
      overrideAccess: false,
      ...(user === undefined ? {} : { user }),
    });

  it("a person reads their own reservations; the academy's manager all; the association none", async () => {
    const { id } = await createSession({ capacity: 5 });
    await reserveSessionSeat(payload, person(7), id);
    await reserveSessionSeat(payload, volunteer, id);

    await expect(read()).rejects.toThrow();
    const own = await read(person(7));
    expect(own.docs.length).toBeGreaterThan(0);
    expect(own.docs.every(({ participant }) => participant === person(7).id)).toBe(true);
    // The association's staff member is a participant like any other: their own seat, nobody else's.
    expect((await read(volunteer)).docs.map(({ participant }) => participant)).toEqual([
      volunteer.id,
    ]);
    const all = await read(manager);
    expect(all.docs.map(({ participantEmail }) => participantEmail)).toContain(person(7).email);
  });

  it("nobody writes a reservation through the API, not even a super admin", async () => {
    const { id } = await createSession();
    await reserveSessionSeat(payload, person(0), id);
    const reservation = await reservationOf(id, person(0));
    for (const user of [person(0), volunteer, manager, superAdmin]) {
      const acting = { user, overrideAccess: false } as const;
      await expect(
        payload.create({
          collection: "seat-reservations",
          data: { session: id, participant: user.id, status: "confirmed" },
          ...acting,
        }),
      ).rejects.toThrow();
      await expect(
        payload.update({
          collection: "seat-reservations",
          id: reservation.id,
          data: { status: "confirmed" },
          ...acting,
        }),
      ).rejects.toThrow();
      await expect(
        payload.delete({ collection: "seat-reservations", id: reservation.id, ...acting }),
      ).rejects.toThrow();
    }
  });

  it("the association cannot create or edit a session", async () => {
    const { id } = await createSession();
    await expect(editSession(id, { capacity: 9 }, volunteer)).rejects.toThrow();
    await expect(
      payload.create({
        collection: "public-sessions",
        data: sessionData(),
        user: volunteer,
        overrideAccess: false,
      }),
    ).rejects.toThrow();
  });

  it("the training page lists open, upcoming sessions with the seats left", async () => {
    const cards = () => findUpcomingSessions("upwilling", SEED_SESSION_TRAINING);
    const before = await cards();
    const { id } = await createSession({
      capacity: 2,
      startsAt: new Date(Date.now() + DAY_MS).toISOString(),
    });
    const draft = await createSession({ status: "draft" });
    const seatsLeft = async () => (await cards()).find((card) => card.id === id)?.seatsLeft;
    expect(await seatsLeft()).toBe(2);
    expect((await cards()).map((card) => card.id)).not.toContain(draft.id);
    expect((await cards()).length).toBeGreaterThanOrEqual(Math.min(20, before.length));
    await reserveSessionSeat(payload, person(0), id);
    expect(await seatsLeft()).toBe(1);
    await reserveSessionSeat(payload, person(1), id);
    await reserveSessionSeat(payload, person(2), id);
    expect(await seatsLeft()).toBe(0);
    expect(await findUpcomingSessions("careerboost", SEED_SESSION_TRAINING)).toEqual([]);
  });

  it("« Mes réservations » shows a manager their own only", async () => {
    const { id } = await createSession({ capacity: 5 });
    await reserveSessionSeat(payload, person(0), id);
    await reserveSessionSeat(payload, manager, id);
    const own = await findOwnReservations(manager);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({
      status: "held",
      sessionStatus: "open",
      training: { slug: SEED_SESSION_TRAINING },
    });
  });
});

describe("emails", () => {
  it("puts no personal data in the job, and reads the address when sending", async () => {
    const send = vi.spyOn(payload, "sendEmail").mockResolvedValue(undefined);
    const { id } = await createSession();
    await reserveSessionSeat(payload, person(3), id);
    const reservation = await reservationOf(id, person(3));
    expect((await jobs()).map(({ input }) => input)).toEqual([
      { reservationId: reservation.id, message: "held" },
    ]);

    await payload.jobs.run({ limit: 5 });
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0] as { to: string; subject: string; text: string };
    expect(message.to).toBe(person(3).email);
    expect(message.subject).toBe(
      "Votre place est réservée, en attente de paiement — UpWilling Académie",
    );
    expect(message.text).toContain("/compte/reservations");
    expect(message.text).toContain("(heure de Paris)");
  });

  it("drops a message that is no longer true, and one whose account was deleted", async () => {
    const send = vi.spyOn(payload, "sendEmail").mockResolvedValue(undefined);
    const { id } = await createSession({ capacity: 2 });
    const gone = await payload.create({
      collection: "users",
      data: {
        email: "supprime@example.test",
        password: "une phrase de passe synthétique",
        _verified: true,
      },
      overrideAccess: true,
    });
    await reserveSessionSeat(payload, person(4), id);
    await reserveSessionSeat(payload, gone, id);
    await cancelOwnReservation(payload, person(4), (await reservationOf(id, person(4))).id);
    await payload.delete({ collection: "users", id: gone.id, overrideAccess: true });

    await payload.jobs.run({ limit: 5 });
    expect(send).not.toHaveBeenCalled();
    expect(await jobs()).toEqual([]);
    // The reservation stays, without its person.
    expect((await reservations(id)).map(({ participant }) => participant)).toEqual([
      person(4).id,
      null,
    ]);
  });
});

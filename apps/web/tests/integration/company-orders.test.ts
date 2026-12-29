import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import type Stripe from "stripe";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { startStripeSimulator, type StripeSimulator } from "../../scripts/stripe-simulator";
import {
  anonymizeCompanyOrders,
  eraseUnpaidCompanyOrders,
  exportCompanyOrders,
} from "../../src/modules/catalog/services/company-order-data";
import {
  applyOrderToCompanySeats,
  type ConfirmedSeats,
} from "../../src/modules/catalog/services/company-order-payment";
import {
  findOrderableSession,
  findOwnCompanyOrders,
} from "../../src/modules/catalog/services/company-order-views";
import {
  cancelCompanyOrder,
  resumeCompanyPayment,
  startCompanyOrder,
  type CompanyOrderRequest,
} from "../../src/modules/catalog/services/company-orders";
import {
  expireOverdueReservations,
  reserveSessionSeat,
} from "../../src/modules/catalog/services/seats";
import { processStripeEvent } from "../../src/modules/commerce/jobs/process-stripe-event";
import { PAYMENTS_QUEUE } from "../../src/modules/commerce/jobs/queue";
import { handleStripeWebhook } from "../../src/modules/commerce/server/stripe-webhook";
import type * as StripeClientModule from "../../src/modules/commerce/services/stripe-client";
import { stripeFor } from "../../src/modules/commerce/services/stripe-client";
import config from "../../src/payload.config";
import type { CompanyOrder, Order, PublicSession } from "../../src/payload-types";
import { type ActingUser, deleteInvoices, findActingUser, loadSiteIds, type Site } from "./support";

// Company orders (Task 7.1, AC-03) against a real database, the real `stripe` package and our Stripe simulator. People and
// companies are synthetic; 123456782 only passes the checksum.
const request = vi.hoisted(() => ({ host: "", ip: "" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host, "x-real-ip": request.ip })),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
/** What the actions get instead of a client made from the environment, which has no key. */
const shared = vi.hoisted((): { stripe: unknown } => ({ stripe: undefined }));
vi.mock("../../src/modules/commerce/services/stripe-client", async (importOriginal) => {
  const original = await importOriginal<typeof StripeClientModule>();
  return {
    ...original,
    stripeFor: (...args: Parameters<typeof original.stripeFor>) =>
      args.length === 1 && shared.stripe !== undefined
        ? (shared.stripe as Stripe)
        : original.stripeFor(...args),
  };
});

const { cancelCompanyOrderAction, resumeCompanyPaymentAction, startCompanyOrderAction } =
  await import("../../src/modules/catalog/server/company-order-actions");

const SECRET = "whsec_a";
const DAY_MS = 86_400_000;
const HOME = "http://upwilling.localhost:3000";
const PRICE = 45_000;
const NO_REDUCTION = { promoCode: "", member: false };
const STRIPE_DOWN = {
  checkout: {
    sessions: {
      create: () => Promise.reject(new Error("no answer (synthetic)")),
      expire: () => Promise.reject(new Error("no answer (synthetic)")),
      retrieve: () => Promise.reject(new Error("no answer (synthetic)")),
    },
  },
} as unknown as Stripe;

let payload: Payload;
let app: Server;
let simulator: StripeSimulator;
let stripe: Stripe;
let trainingId: number;
let manager: ActingUser;
let eventNumber = 0;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
const buyers: ActingUser[] = [];

const site = () => ({ tenant: "upwilling" as const, tenantId: tenantId.upwilling });
const buyer = (index = 0): ActingUser => {
  const found = buyers[index];
  if (found === undefined) {
    throw new Error(`no buyer ${String(index)}`);
  }
  return found;
};
const company = (seats: number) => ({
  companyName: "Société Exemple",
  siren: "123456782",
  billingAddress: "1 rue de l’Exemple\n00000 Exempleville",
  contactName: "Prénom Exemple",
  participants: Array.from({ length: seats }, (_, index) => ({
    name: `Personne ${String(index)}`,
    email: `personne-${String(index)}@example.test`,
  })),
});

const execute = async (query: ReturnType<typeof sql>) =>
  (
    await (
      payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
      }
    ).drizzle.execute(query)
  ).rows;

const createSession = (changes: Partial<PublicSession> = {}) => {
  const startsAt = Date.now() + 30 * DAY_MS;
  return payload.create({
    collection: "public-sessions",
    data: {
      training: trainingId,
      status: "open",
      startsAt: new Date(startsAt).toISOString(),
      startsAt_tz: "Europe/Paris",
      endsAt: new Date(startsAt + 8 * 3_600_000).toISOString(),
      endsAt_tz: "Europe/Paris",
      location: "Salle de test",
      capacity: 3,
      tenant: tenantId.upwilling,
      ...changes,
    },
    depth: 0,
    overrideAccess: true,
  });
};
const cancelSession = (id: number) =>
  payload.update({
    collection: "public-sessions",
    id,
    data: { status: "cancelled" },
    depth: 0,
    user: manager,
    overrideAccess: false,
  });

type Changes = Partial<CompanyOrderRequest> & { seats?: number };
const start = (
  sessionId: number,
  { seats = 2, ...changes }: Changes = {},
  now?: Date,
  client = stripe,
) =>
  startCompanyOrder(
    payload,
    client,
    site(),
    {
      user: buyer(),
      sessionId,
      shownUnitPriceCents: PRICE,
      order: company(seats),
      asked: NO_REDUCTION,
      home: HOME,
      ...changes,
    },
    now,
  );
async function open(...args: Parameters<typeof start>) {
  const result = await start(...args);
  if (!result.ok || result.url === null) {
    throw new Error(`refused: ${JSON.stringify(result)}`);
  }
  return { id: result.companyOrderId, url: result.url };
}

async function choose(url: string, action: string): Promise<Response> {
  const response = await fetch(url, {
    method: "POST",
    body: new URLSearchParams({ action }),
    redirect: "manual",
  });
  await simulator.settled();
  return response;
}
const runJobs = () => payload.jobs.run({ queue: PAYMENTS_QUEUE, limit: 100 });

const all = { sort: "id", depth: 0, pagination: false, overrideAccess: true } as const;
const companyOrders = async (): Promise<CompanyOrder[]> =>
  (await payload.find({ collection: "company-orders", ...all })).docs;
const orders = async (): Promise<Order[]> =>
  (await payload.find({ collection: "orders", ...all })).docs;
const seatsOf = async (sessionId: number) =>
  (
    await payload.find({
      collection: "seat-reservations",
      where: { session: { equals: sessionId } },
      ...all,
    })
  ).docs;
const seatStates = async (sessionId: number) =>
  (await seatsOf(sessionId)).map(({ status }) => status);
const states = async () => (await companyOrders()).map(({ status }) => status);
async function only<T>(list: Promise<T[]>): Promise<T> {
  const [first, ...others] = await list;
  if (first === undefined || others.length > 0) {
    throw new Error("expected exactly one");
  }
  return first;
}
const notices = async () =>
  (
    await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "companyOrderNotice" } },
      ...all,
      sort: "createdAt",
      showHiddenFields: true,
    })
  ).docs.map(({ input }) => (input as { message: string }).message);

/** Processes an event for an order, as if Stripe had sent it. */
async function apply(
  order: Order,
  type: "completed" | "expired",
  confirmed: ConfirmedSeats[] = [],
): Promise<void> {
  const { id } = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId.upwilling,
      eventId: `evt_company_${String(++eventNumber)}`,
      type: `checkout.session.${type}`,
      sessionId: "cs_test_company",
      orderReference: order.reference,
      paymentStatus: type === "completed" ? "paid" : "unpaid",
      amountCents: order.totalCents,
      currency: "eur",
    },
    overrideAccess: true,
  });
  await processStripeEvent(payload, id, [
    applyOrderToCompanySeats([
      (_req, seats) => {
        confirmed.push(seats);
        return Promise.resolve();
      },
    ]),
  ]);
}
const setSwitch = (companyOrdersOpen: boolean | null) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { features: { companyOrders: companyOrdersOpen } },
    overrideAccess: true,
  });

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  const { docs } = await payload.find({
    collection: "trainings",
    where: { slug: { equals: SEED_SESSION_TRAINING } },
    depth: 0,
    overrideAccess: true,
  });
  trainingId = docs[0]?.id ?? 0;
  await payload.update({
    collection: "trainings",
    id: trainingId,
    data: { onQuote: false, priceExclTaxCents: PRICE },
    overrideAccess: true,
  });
  manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  for (let index = 0; index < 12; index += 1) {
    const user: unknown = await payload.db.create({
      collection: "users",
      data: { email: `acheteur-${String(index)}@example.test`, _verified: true },
    });
    buyers.push({ ...(user as ActingUser), collection: "users" });
  }

  // Stands for the cms container: hands the webhooks to the same handler as the route.
  app = createServer((incoming, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming as AsyncIterable<Buffer>) {
        chunks.push(chunk);
      }
      const answer = await handleStripeWebhook(
        new Request("http://hooks.localhost/x", {
          method: "POST",
          body: Buffer.concat(chunks).toString("utf8"),
          headers: { "stripe-signature": String(incoming.headers["stripe-signature"]) },
        }),
        { payload, site: site(), webhookSecret: SECRET, deployEnv: "local" },
      );
      response.writeHead(answer.status).end();
    })().catch(() => response.writeHead(500).end());
  });
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  const { port } = app.address() as AddressInfo;
  simulator = await startStripeSimulator({
    accounts: [{ site: "upwilling", secretKey: "sk_test_sim_upwilling", webhookSecret: SECRET }],
    port: 0,
    webhook: { origin: `http://127.0.0.1:${String(port)}`, host: "hooks.localhost:3000" },
    delayMs: 0,
    retryMs: 0,
  });
  stripe = stripeFor("upwilling", {
    STRIPE_API_URL: simulator.origin,
    STRIPE_SECRET_KEY__UPWILLING: "sk_test_sim_upwilling",
  });
}, 120_000);

beforeEach(async () => {
  request.host = "upwilling.localhost:3000";
  request.ip = "203.0.113.1";
  acting.user = buyer();
  shared.stripe = stripe;
  await setSwitch(true);
  await deleteInvoices(payload);
  for (const collection of [
    "seat-reservations",
    "company-orders",
    "stripe-events",
    "orders",
    "commerce-settings",
    "payload-jobs",
  ] as const) {
    await payload.db.deleteMany({ collection, where: { id: { exists: true } } });
  }
  await execute(sql`DELETE FROM "rate_limits"`);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await simulator.close();
  await new Promise((resolve) => app.close(resolve));
  await payload.destroy();
});

describe("from the order to the confirmed seats", () => {
  it.each(["pay", "pay-twice"])("%s: seats held, then confirmed once by the job", async (how) => {
    const session = await createSession();
    const { id, url } = await open(session.id);
    expect(await seatStates(session.id)).toEqual(["held", "held"]);
    expect(await only(orders())).toMatchObject({
      status: "awaiting_payment",
      totalCents: 2 * PRICE,
      customerName: "Société Exemple",
      customerEmail: buyer().email,
    });

    await choose(url, how);
    // The page the buyer comes back to changes nothing: only the job does.
    expect(await states()).toEqual(["pending_payment"]);
    await runJobs();
    await runJobs();
    const order = await only(orders());
    expect(await only(companyOrders())).toMatchObject({
      id,
      status: "confirmed",
      seats: 2,
      unitPriceCents: PRICE,
      totalCents: 2 * PRICE,
      vatNote: expect.stringContaining("[Mention provisoire]") as string,
      paidAt: order.paidAt,
      orderReference: order.reference,
    });
    const seats = await seatsOf(session.id);
    expect(seats).toHaveLength(2);
    for (const seat of seats) {
      expect(seat).toMatchObject({ status: "confirmed", companyOrder: id, expiresAt: null });
      expect(seat.participant ?? null).toBeNull();
    }
    expect(await notices()).toEqual(["confirmed"]);
  });

  it("an abandoned page frees the seats, and the buyer may order again", async () => {
    const session = await createSession({ capacity: 2 });
    await choose((await open(session.id)).url, "abandon");
    await runJobs();
    expect(await states()).toEqual(["cancelled"]);
    expect(await seatStates(session.id)).not.toContain("held");
    await open(session.id);
    expect(await states()).toEqual(["cancelled", "pending_payment"]);
  });

  it("offers cards only: a delayed payment would outlive the seats", async () => {
    const { url } = await open((await createSession()).id);
    const page = await (await fetch(url)).text();
    expect(page).toContain('value="pay"');
    expect(page).not.toContain("delayed");
    expect((await choose(url, "delayed-ok")).status).toBeGreaterThanOrEqual(400);
    await runJobs();
    expect(await states()).toEqual(["pending_payment"]);
  });

  it("confirms once, and tells the online courses once, whatever Stripe repeats", async () => {
    const session = await createSession();
    const { id } = await open(session.id);
    const order = await only(orders());
    const confirmed: ConfirmedSeats[] = [];
    await apply(order, "completed", confirmed);
    await apply(order, "completed", confirmed);
    await apply(order, "expired", confirmed);
    expect(confirmed).toEqual([
      { companyOrderId: id, tenantId: tenantId.upwilling, sessionId: session.id },
    ]);
    expect(await states()).toEqual(["confirmed"]);
    expect(await seatStates(session.id)).toEqual(["confirmed", "confirmed"]);
    expect(await notices()).toEqual(["confirmed"]);
  });

  it("a payment told after the end of the page is « à rembourser », not lost", async () => {
    const session = await createSession();
    await open(session.id);
    const order = await only(orders());
    const confirmed: ConfirmedSeats[] = [];
    await apply(order, "expired", confirmed);
    expect(await states()).toEqual(["cancelled"]);
    await apply(order, "completed", confirmed);
    expect(await only(companyOrders())).toMatchObject({
      status: "to_refund",
      paidAt: expect.any(String) as string,
    });
    expect(confirmed).toEqual([]);
    expect(await seatStates(session.id)).not.toContain("confirmed");
    expect(await notices()).toEqual(["seatsLost"]);
  });

  it("saves the payment and its seats together, or neither", async () => {
    const session = await createSession();
    await open(session.id);
    const order = await only(orders());
    const { id: event } = await payload.create({
      collection: "stripe-events",
      data: {
        tenant: tenantId.upwilling,
        eventId: `evt_company_${String(++eventNumber)}`,
        type: "checkout.session.completed",
        sessionId: "cs_test_company",
        orderReference: order.reference,
        paymentStatus: "paid",
        amountCents: order.totalCents,
        currency: "eur",
      },
      overrideAccess: true,
    });
    const failing = applyOrderToCompanySeats([
      () => Promise.reject(new Error("the course went away")),
    ]);
    await expect(processStripeEvent(payload, event, [failing])).rejects.toThrow("went away");
    expect((await only(orders())).status).toBe("awaiting_payment");
    expect(await states()).toEqual(["pending_payment"]);
    expect(await seatStates(session.id)).toEqual(["held", "held"]);
    await processStripeEvent(payload, event, [applyOrderToCompanySeats([])]);
    expect(await states()).toEqual(["confirmed"]);
  });

  it("saves the order, the company's order and the seats together, or nothing", async () => {
    const session = await createSession();
    const create = payload.create.bind(payload);
    let seats = 0;
    vi.spyOn(payload, "create").mockImplementation((args: Parameters<typeof create>[0]) =>
      args.collection === "seat-reservations" && ++seats === 2
        ? Promise.reject(new Error("the database went away"))
        : create(args),
    );
    await expect(start(session.id)).rejects.toThrow("went away");
    expect(seats).toBe(2);
    expect([await orders(), await companyOrders(), await seatsOf(session.id)]).toEqual([
      [],
      [],
      [],
    ]);
  });
});

describe("the last seats", () => {
  it("ten companies at once for the last seats: never more than there are, never a part", async () => {
    const session = await createSession({ capacity: 5 });
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) => start(session.id, { user: buyer(index) })),
    );
    expect(results.filter(({ ok }) => ok)).toHaveLength(2);
    expect(
      results.filter((result) => !result.ok && result.reason === "notEnoughSeats"),
    ).toHaveLength(8);
    expect(await seatStates(session.id)).toEqual(["held", "held", "held", "held"]);
    expect(await companyOrders()).toHaveLength(2);
    expect(await orders()).toHaveLength(2);
  }, 60_000);

  it("companies and people compete for the same seats", async () => {
    const session = await createSession({ capacity: 4 });
    await Promise.all([
      ...[0, 1, 2, 3].map((index) => start(session.id, { user: buyer(index) })),
      ...[4, 5, 6, 7].map((index) => reserveSessionSeat(payload, buyer(index), session.id)),
    ]);
    const held = (await seatStates(session.id)).filter((status) => status === "held");
    expect(held.length).toBeLessThanOrEqual(4);
  }, 60_000);

  it("a double click makes one order", async () => {
    const session = await createSession({ capacity: 10 });
    const results = await Promise.all([1, 2, 3, 4].map(() => start(session.id)));
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    const { id } = await only(companyOrders());
    for (const result of results) {
      expect(result).toMatchObject(
        result.ok ? { companyOrderId: id } : { reason: "alreadyPending", companyOrderId: id },
      );
    }
    expect(await seatStates(session.id)).toEqual(["held", "held"]);
  });

  it("says how many seats are left", async () => {
    const session = await createSession({ capacity: 3 });
    await open(session.id);
    expect(await start(session.id, { user: buyer(1) })).toEqual({
      ok: false,
      reason: "notEnoughSeats",
      seatsLeft: 1,
    });
  });

  it("a freed seat goes to the waitlist before a company", async () => {
    const session = await createSession({ capacity: 2 });
    const { id } = await open(session.id);
    await reserveSessionSeat(payload, buyer(1), session.id);
    expect(await seatStates(session.id)).toEqual(["held", "held", "waitlisted"]);
    await cancelCompanyOrder(payload, stripe, site(), buyer(), id);
    expect((await seatStates(session.id)).at(-1)).toBe("offered");
    expect(await start(session.id, { user: buyer(2) })).toMatchObject({ seatsLeft: 1 });
  });
});

describe("seats that are not paid in time", () => {
  const longAgo = () => new Date(Date.now() - 25 * 3_600_000);

  it("are freed by the worker, with their order", async () => {
    const session = await createSession({ capacity: 2 });
    await start(session.id, {}, longAgo(), STRIPE_DOWN);
    await expireOverdueReservations(payload);
    expect(await states()).toEqual(["cancelled"]);
    expect(await seatStates(session.id)).toEqual(["expired", "expired"]);
  });

  it("are freed by the next company that orders", async () => {
    const session = await createSession({ capacity: 2 });
    await start(session.id, {}, longAgo(), STRIPE_DOWN);
    await open(session.id, { user: buyer(1) });
    expect(await states()).toEqual(["cancelled", "pending_payment"]);
  });

  it.each([true, false])(
    "paid after that: « à rembourser », even if nobody noticed the deadline (worker ran: %s)",
    async (workerRan) => {
      const session = await createSession({ capacity: 2 });
      await start(session.id, {}, longAgo(), STRIPE_DOWN);
      if (workerRan) {
        await expireOverdueReservations(payload);
      }
      await apply(await only(orders()), "completed");
      expect(await states()).toEqual(["to_refund"]);
      expect(await notices()).toEqual(["seatsLost"]);
      // The seats are for somebody else.
      await open(session.id, { user: buyer(1) });
    },
  );
});

describe("what the buyer's browser cannot decide", () => {
  it("another price than today's stops the order", async () => {
    const session = await createSession();
    for (const shownUnitPriceCents of [1, PRICE - 1, PRICE + 1]) {
      expect(await start(session.id, { shownUnitPriceCents })).toEqual({
        ok: false,
        reason: "priceChanged",
      });
    }
    expect(await companyOrders()).toEqual([]);
  });

  it("a session of nobody, cancelled, started, too close or of a draft training", async () => {
    const at = (ms: number) => ({
      startsAt: new Date(Date.now() + ms).toISOString(),
      endsAt: new Date(Date.now() + ms + 3_600_000).toISOString(),
    });
    const cancelled = await createSession();
    await cancelSession(cancelled.id);
    const later = await createSession(at(3 * 3_600_000));
    expect(await start(999_999)).toEqual({ ok: false, reason: "closed" });
    expect(await start(cancelled.id)).toEqual({ ok: false, reason: "closed" });
    const inFourHours = new Date(Date.now() + 4 * 3_600_000);
    expect(await start(later.id, {}, inFourHours)).toEqual({ ok: false, reason: "closed" });
    const inTwoHours = new Date(Date.now() + 2 * 3_600_000);
    expect(await start(later.id, {}, inTwoHours)).toEqual({ ok: false, reason: "tooLate" });
    expect(await companyOrders()).toEqual([]);
  });

  it("the academy's session cannot be ordered through the association", async () => {
    const session = await createSession();
    const other = { tenant: "careerboost" as const, tenantId: tenantId.careerboost };
    expect(
      await startCompanyOrder(payload, stripe, other, {
        user: buyer(),
        sessionId: session.id,
        shownUnitPriceCents: PRICE,
        order: company(1),
        asked: NO_REDUCTION,
        home: HOME,
      }),
    ).toEqual({ ok: false, reason: "closed" });
    expect(await findOrderableSession(payload, other, session.id)).toBeNull();
  });

  it("a training « sur devis » is not sold online", async () => {
    const session = await createSession();
    const price = (onQuote: boolean) =>
      payload.update({
        collection: "trainings",
        id: trainingId,
        data: { onQuote, priceExclTaxCents: onQuote ? null : PRICE },
        overrideAccess: true,
      });
    await price(true);
    try {
      expect(await start(session.id)).toEqual({ ok: false, reason: "noOnlinePrice" });
      expect((await findOrderableSession(payload, site(), session.id))?.pricing).toBeNull();
    } finally {
      await price(false);
    }
  });
});

describe("production", () => {
  const inProduction = async (sessionId: number) =>
    startCompanyOrder(
      payload,
      stripe,
      site(),
      {
        user: buyer(),
        sessionId,
        shownUnitPriceCents: PRICE,
        order: company(1),
        asked: NO_REDUCTION,
        home: HOME,
      },
      new Date(),
      "production",
    );

  it("sells nothing while a legal detail is missing or the sales settings are not validated", async () => {
    const session = await createSession();
    const legal = {
      entityName: "Académie Exemple",
      legalForm: "Forme de test",
      address: "1 rue de l’Exemple",
      registration: "Immatriculation de test",
      trainingDeclaration: "Déclaration de test",
    };
    const save = (changes: Partial<Record<keyof typeof legal, string | null>>) =>
      payload.update({
        collection: "site-settings",
        id: settingsId.upwilling,
        data: { legal: { ...legal, ...changes } },
        overrideAccess: true,
      });
    await save({});
    expect(await inProduction(session.id)).toEqual({ ok: false, reason: "notReady" });
    await payload.create({
      collection: "commerce-settings",
      data: {
        tenant: tenantId.upwilling,
        confirmed: true,
        confirmedBy: "Comptable de test, le 28/12/2026",
        vatRegime: "exempt_training",
        vatMention: "Mention de test",
        paymentTermsDays: 30,
        withdrawalDays: 14,
        firstPaymentMaxPercent: 30,
      },
      overrideAccess: true,
    });
    for (const field of Object.keys(legal)) {
      await save({ [field]: null });
      expect(await inProduction(session.id), field).toEqual({ ok: false, reason: "notReady" });
    }
    expect(await companyOrders()).toEqual([]);
    await save({});
    expect(await inProduction(session.id)).toMatchObject({ ok: true });
    expect((await only(companyOrders())).vatNote).toBe("Mention de test");
  });
});

describe("paying later, giving up", () => {
  const resume = (companyOrderId: number, user = buyer(), now?: Date) =>
    resumeCompanyPayment(payload, stripe, site(), { user, companyOrderId, home: HOME }, now);

  it("gives the same page again, until it closes", async () => {
    const { id, url } = await open((await createSession()).id);
    expect(await resume(id)).toEqual({ ok: true, url });
    expect(await resume(id, buyer(1))).toEqual({ ok: false, reason: "notFound" });
    const later = new Date(Date.now() + 61 * 60_000);
    expect(await resume(id, buyer(), later)).toEqual({ ok: false, reason: "notPayable" });
    await choose(url, "pay");
    expect(await resume(id)).toEqual({ ok: false, reason: "notPayable" });
  });

  it("keeps the order when Stripe does not answer, and opens its page afterwards", async () => {
    const session = await createSession();
    const result = await start(session.id, {}, undefined, STRIPE_DOWN);
    expect(result).toMatchObject({ ok: true, url: null });
    const { id } = await only(companyOrders());
    const resumed = await resume(id);
    if (!resumed.ok) {
      throw new Error(resumed.reason);
    }
    await choose(resumed.url, "pay");
    await runJobs();
    expect(await states()).toEqual(["confirmed"]);
  });

  it("the buyer gives up: page closed, seats free; again changes nothing; nobody else may", async () => {
    const session = await createSession();
    const { id, url } = await open(session.id);
    const cancel = (user: ActingUser) => cancelCompanyOrder(payload, stripe, site(), user, id);
    expect(await cancel(buyer(1))).toEqual({ ok: false, reason: "notFound" });
    expect(await cancel(buyer())).toEqual({ ok: true });
    expect(await cancel(buyer())).toEqual({ ok: true });
    await choose(url, "pay");
    await runJobs();
    expect(await states()).toEqual(["cancelled"]);
    expect(await seatStates(session.id)).toEqual(["released", "released"]);
  });

  it("cannot give up what is paid, even before the webhook is processed", async () => {
    const { id, url } = await open((await createSession()).id);
    await choose(url, "pay");
    const cancel = () => cancelCompanyOrder(payload, stripe, site(), buyer(), id);
    expect(await cancel()).toEqual({ ok: false, reason: "paid" });
    await runJobs();
    expect(await cancel()).toEqual({ ok: false, reason: "paid" });
    expect(await states()).toEqual(["confirmed"]);
  });

  it("frees the seats when Stripe does not answer; a payment after all is « à rembourser »", async () => {
    const session = await createSession();
    const { id, url } = await open(session.id);
    expect(await cancelCompanyOrder(payload, STRIPE_DOWN, site(), buyer(), id)).toEqual({
      ok: true,
    });
    await choose(url, "pay");
    await runJobs();
    expect(await states()).toEqual(["to_refund"]);
    expect(await seatStates(session.id)).toEqual(["released", "released"]);
  });
});

describe("the academy cancels the session", () => {
  it("what was paid is « à rembourser », the rest is over, and the buyers are told", async () => {
    const session = await createSession({ capacity: 4 });
    const paid = await open(session.id);
    await choose(paid.url, "pay");
    await runJobs();
    const pending = await open(session.id, { user: buyer(1) });
    await payload.db.deleteMany({
      collection: "payload-jobs",
      where: { id: { exists: true } },
    });

    await cancelSession(session.id);
    expect(await states()).toEqual(["to_refund", "cancelled"]);
    expect(await seatStates(session.id)).toEqual(Array(4).fill("released"));
    expect(await notices()).toEqual(["sessionCancelledToRefund", "sessionCancelled"]);

    // The page of the second one is still open at Stripe.
    await choose(pending.url, "pay");
    await runJobs();
    expect(await states()).toEqual(["to_refund", "to_refund"]);
  });
});

describe("emails", () => {
  it("one to the buyer, none to the participants, and nothing personal in the job", async () => {
    const send = vi.spyOn(payload, "sendEmail").mockResolvedValue(undefined);
    const { url } = await open((await createSession()).id);
    await choose(url, "pay");
    await runJobs();
    const { docs } = await payload.find({
      collection: "payload-jobs",
      where: { taskSlug: { equals: "companyOrderNotice" } },
      ...all,
      showHiddenFields: true,
    });
    expect(JSON.stringify(docs)).not.toMatch(/@example\.test|Société|Personne/);
    await payload.jobs.run({ limit: 10 });
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0] as { to: string; text: string };
    expect(message.to).toBe(buyer().email);
    expect(message.text).not.toContain("personne-0@example.test");
  });

  it("drops one that is no longer true", async () => {
    const send = vi.spyOn(payload, "sendEmail").mockResolvedValue(undefined);
    const session = await createSession();
    const { url } = await open(session.id);
    await choose(url, "pay");
    await runJobs();
    await cancelSession(session.id);
    await payload.jobs.run({ limit: 10 });
    // « Confirmée » is dropped: only the cancellation leaves.
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("who reads the orders", () => {
  it("their buyer, the academy's catalogue managers and super admins; nobody writes", async () => {
    const session = await createSession();
    const { id } = await open(session.id);
    const { id: _id, ...copy } = await only(companyOrders());
    const admin = await findActingUser(payload, SEED_ADMIN.email);
    const academyEditor = await payload.create({
      collection: "users",
      data: {
        email: "redaction.upwilling@example.test",
        password: "synthetic-password-1",
        roles: ["staff"],
        tenants: [{ tenant: tenantId.upwilling, role: "editor" }],
        _verified: true,
      },
      overrideAccess: true,
    });
    const refused = [
      buyer(1),
      await findActingUser(payload, academyEditor.email),
      await findActingUser(payload, SEED_STAFF.careerboost.email),
      await findActingUser(payload, SEED_TRAINER.email),
      await findActingUser(payload, SEED_PUBLIC.email),
      undefined,
    ];
    const as = (user: ActingUser | undefined) =>
      ({
        collection: "company-orders",
        overrideAccess: false,
        ...(user === undefined ? {} : { user }),
      }) as const;
    /** The ids they get; a refusal is an empty list. */
    const seen = (user: ActingUser | undefined) =>
      payload.find(as(user)).then(
        ({ docs }) => docs.map((doc) => doc.id),
        (error: unknown) => {
          expect(error).toMatchObject({ status: 403 });
          return [];
        },
      );
    for (const reader of [buyer(), manager, admin]) {
      expect(await seen(reader)).toEqual([id]);
    }
    for (const reader of refused) {
      expect(await seen(reader)).toEqual([]);
    }
    for (const writer of [buyer(), manager, admin, ...refused]) {
      await expect(
        payload.create({ ...as(writer), data: { ...copy, orderReference: "session-copie" } }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        payload.update({ ...as(writer), id, data: { status: "confirmed" } }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(payload.delete({ ...as(writer), id })).rejects.toMatchObject({ status: 403 });
    }
    expect(await states()).toEqual(["pending_payment"]);
  });

  it("a manager's own page shows their own orders, not everybody's", async () => {
    const { id } = await open((await createSession()).id);
    expect(await findOwnCompanyOrders(payload, site(), manager)).toEqual([]);
    expect(await findOwnCompanyOrders(payload, site(), buyer(1), id)).toEqual([]);
    expect(await findOwnCompanyOrders(payload, site(), buyer(), id)).toMatchObject([
      { id, status: "pending_payment", participants: company(2).participants },
    ]);
  });

  it("the database itself refuses an impossible order or seat", async () => {
    const session = await createSession({ capacity: 10 });
    await open(session.id);
    const { id: _id, participants: _participants, ...copy } = await only(companyOrders());
    const again = (data: Partial<CompanyOrder>) =>
      payload.create({
        collection: "company-orders",
        data: {
          ...copy,
          buyer: buyer(1).id,
          orderReference: `session-double-${String(++eventNumber)}`,
          ...data,
        },
        overrideAccess: true,
      });
    await expect(again({ buyer: buyer().id })).rejects.toThrow();
    await expect(again({ status: "confirmed" })).rejects.toThrow();
    await expect(again({ paidAt: new Date().toISOString() })).rejects.toThrow();
    await expect(again({ totalCents: 1 })).rejects.toThrow();
    await expect(again({ orderReference: copy.orderReference })).rejects.toThrow();
    await expect(
      execute(sql`UPDATE "seat_reservations" SET "participant_id" = ${buyer().id}`),
    ).rejects.toThrow();
    await again({});
  });
});

describe("the form", () => {
  const post = (changes: Record<string, string | string[]> = {}, session = 0) => {
    const { participants, ...fields } = company(2);
    const formData = new FormData();
    const values = {
      ...fields,
      onBehalfOfCompany: "on",
      session: String(session),
      unitPriceCents: String(PRICE),
      participantName: participants.map(({ name }) => name),
      participantEmail: participants.map(({ email }) => email),
      ...changes,
    };
    for (const [name, value] of Object.entries(values)) {
      for (const one of [value].flat()) {
        formData.append(name, one);
      }
    }
    return startCompanyOrderAction({ status: "idle" }, formData);
  };
  const button = (id: number) => {
    const formData = new FormData();
    formData.set("order", String(id));
    return formData;
  };
  const goesTo = (address: string) => ({ digest: expect.stringContaining(address) as string });
  const says = (message: string) => ({
    status: "error",
    message: expect.stringContaining(message) as string,
  });

  it("goes to Stripe's page, then to the order already made", async () => {
    const session = await createSession();
    await expect(post({}, session.id)).rejects.toMatchObject(goesTo(simulator.origin));
    const { id } = await only(companyOrders());
    await expect(post({}, session.id)).rejects.toMatchObject(
      goesTo(`/compte/commandes/${String(id)}?paiement=deja`),
    );
    await expect(resumeCompanyPaymentAction({ status: "idle" }, button(id))).rejects.toMatchObject(
      goesTo(simulator.origin),
    );
    acting.user = buyer(1);
    for (const action of [resumeCompanyPaymentAction, cancelCompanyOrderAction]) {
      await expect(action({ status: "idle" }, button(id))).rejects.toMatchObject(goesTo("404"));
    }
    acting.user = buyer();
    await setSwitch(false);
    expect(await resumeCompanyPaymentAction({ status: "idle" }, button(id))).toMatchObject({
      status: "error",
    });
    // Giving up works with the switch off.
    await expect(cancelCompanyOrderAction({ status: "idle" }, button(id))).rejects.toMatchObject(
      goesTo(`/compte/commandes/${String(id)}`),
    );
    expect(await states()).toEqual(["cancelled"]);
  });

  it("is closed until somebody opens it, and asks to log in", async () => {
    const session = await createSession();
    for (const value of [null, false]) {
      await setSwitch(value);
      expect(await post({}, session.id)).toMatchObject({ status: "error", errors: {} });
    }
    await setSwitch(true);
    acting.user = null;
    await expect(post({}, session.id)).rejects.toMatchObject(goesTo("/connexion"));
    expect(await companyOrders()).toEqual([]);
  });

  it("does not exist on the association's site", async () => {
    const session = await createSession();
    request.host = "careerboost.localhost:3000";
    await expect(post({}, session.id)).rejects.toMatchObject(goesTo("404"));
    expect(await companyOrders()).toEqual([]);
  });

  it("refuses a forged price, quantity or session", async () => {
    const session = await createSession();
    expect(await post({ unitPriceCents: "1" }, session.id)).toMatchObject(says("prix a changé"));
    for (const unitPriceCents of ["", "-1", "1e3", "abc"]) {
      expect(await post({ unitPriceCents }, session.id)).toMatchObject({ status: "error" });
    }
    expect(await post({ session: "1 OR 1=1" })).toMatchObject(says("plus ouverte"));
    const crowd = (prefix: string, count: number) =>
      Array.from({ length: count }, (_, index) => `${prefix}${String(index)}@example.test`);
    expect(
      await post(
        { participantName: crowd("n", 5000), participantEmail: crowd("e", 5000) },
        session.id,
      ),
    ).toMatchObject({ errors: { participants: expect.any(String) as string } });
    // More names than addresses: the count is not taken from either.
    expect(
      await post({ participantName: ["A", "B"], participantEmail: ["a@example.test"] }, session.id),
    ).toMatchObject({ errors: { "participants.1.email": expect.any(String) as string } });
    // A quantity or a total of its own is not read at all.
    await expect(
      post({ seats: "1", quantity: "1", totalCents: "1" }, session.id),
    ).rejects.toMatchObject(goesTo(simulator.origin));
    expect(await only(companyOrders())).toMatchObject({ seats: 2, totalCents: 2 * PRICE });
  });

  it("allows ten orders an hour per address", async () => {
    for (let index = 0; index < 10; index += 1) {
      await post({ session: "999999" });
    }
    expect(await post({ session: "999999" })).toMatchObject(says("Trop de tentatives"));
    request.ip = "203.0.113.2";
    expect(await post({ session: "999999" })).toMatchObject(says("plus ouverte"));
  });
});

describe("personal data", () => {
  const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

  it("an unpaid order is erased after thirty days, once, and others never", async () => {
    const session = await createSession({ capacity: 10 });
    const paid = await open(session.id, { user: buyer(1) });
    await choose(paid.url, "pay");
    await choose((await open(session.id)).url, "abandon");
    await runJobs();
    await start(session.id, { user: buyer(2) });
    expect(await eraseUnpaidCompanyOrders(payload, inDays(29.9))).toBe(0);
    expect(await eraseUnpaidCompanyOrders(payload, inDays(30.1))).toBe(1);
    expect(await eraseUnpaidCompanyOrders(payload, inDays(31))).toBe(0);
    const [kept, erased, waiting] = await companyOrders();
    expect([kept?.contactName, waiting?.contactName]).toEqual(Array(2).fill("Prénom Exemple"));
    expect(erased).toMatchObject({
      companyName: null,
      siren: null,
      billingAddress: null,
      contactName: null,
      participants: [],
      seats: 2,
    });
    const paidFor = (await orders()).map(({ customerEmail }) => customerEmail);
    expect(paidFor).toEqual([buyer(1).email, null, buyer(2).email]);
  });

  it("finds a person's orders as buyer or participant; erases the unpaid ones only", async () => {
    const session = await createSession({ capacity: 10 });
    const { id } = await open(session.id);
    const participant = { userId: null, email: " Personne-1@example.test" };
    const byBuyer = { userId: buyer().id, email: buyer().email };
    const nobody = { userId: null, email: "autre@example.test" };
    const found = async (person: typeof byBuyer | typeof participant, where: Site = "upwilling") =>
      (await exportCompanyOrders(payload, tenantId[where], person)).map((order) => order.id);
    expect(await found(byBuyer)).toEqual([id]);
    expect(await found(participant)).toEqual([id]);
    expect(await found(nobody)).toEqual([]);
    expect(await found(byBuyer, "careerboost")).toEqual([]);
    const erase = () => anonymizeCompanyOrders(payload, tenantId.upwilling, participant);
    expect(await erase()).toEqual({ anonymized: 0, kept: 1 });
    await cancelCompanyOrder(payload, stripe, site(), buyer(), id);
    expect(await erase()).toEqual({ anonymized: 1, kept: 0 });
    expect(await found(participant)).toEqual([]);
  });
});

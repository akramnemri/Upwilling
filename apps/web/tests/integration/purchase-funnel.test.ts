import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import type Stripe from "stripe";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { getLogger } from "../../src/lib/logger";
import { eventDay } from "../../src/modules/analytics/definitions";
import { countPageView } from "../../src/modules/analytics/services/page-counters";
import { deleteOldEvents } from "../../src/modules/analytics/services/retention";
import { eraseUnpaidCompanyOrders } from "../../src/modules/catalog/services/company-order-data";
import { applyOrderToCompanySeats } from "../../src/modules/catalog/services/company-order-payment";
import {
  cancelCompanyOrder,
  resumeCompanyPayment,
  startCompanyOrder,
} from "../../src/modules/catalog/services/company-orders";
import {
  cancelAwaitedTransfer,
  recordTransfer,
} from "../../src/modules/catalog/services/company-transfers";
import { countOrderFormOpened } from "../../src/modules/catalog/services/order-form-opened";
import {
  canReadPurchaseFunnel,
  findFunnelTrainings,
  findPurchaseFunnel,
} from "../../src/modules/catalog/services/purchase-funnel";
import { expireOverdueReservations } from "../../src/modules/catalog/services/seats";
import { processStripeEvent } from "../../src/modules/commerce/jobs/process-stripe-event";
import config from "../../src/payload.config";
import type { CompanyOrder, Order } from "../../src/payload-types";
import { type ActingUser, findActingUser, loadSiteIds, type Site } from "./support";

// The purchase funnel (Task 7.5, DA-02, ADR-040) against a real database: each step counted once, nothing personal, a failure
// that costs nothing, and who reads the figures. People and companies are synthetic; 123456782 only passes the checksum.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const PRICE = 45_000;
const DAY_MS = 86_400_000;
const HOME = "http://upwilling.localhost:3000";
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0";

let payload: Payload;
let trainingId: number;
let sessionId: number;
let buyer: ActingUser;
let otherBuyer: ActingUser;
let manager: ActingUser;
let sequence = 0;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;

/** Stripe's payment pages, kept in memory: only what these flows call. */
const pages = new Map<string, "open" | "expired">();
const stripe = {
  checkout: {
    sessions: {
      create: () => {
        const id = `cs_test_funnel_${String(++sequence)}`;
        pages.set(id, "open");
        return Promise.resolve({ id, url: `https://pay.example.test/${id}` });
      },
      retrieve: (id: string) =>
        Promise.resolve({ id, status: pages.get(id), url: `https://pay.example.test/${id}` }),
      expire: (id: string) => {
        pages.set(id, "expired");
        return Promise.resolve({ id });
      },
    },
  },
} as unknown as Stripe;
const down = () => Promise.reject(new Error("no answer (synthetic)"));
const STRIPE_DOWN = {
  checkout: { sessions: { create: down, retrieve: down, expire: down } },
} as unknown as Stripe;

const site = () => ({ tenant: "upwilling" as const, tenantId: tenantId.upwilling });
const execute = async (query: ReturnType<typeof sql>) =>
  (
    await (
      payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
      }
    ).drizzle.execute(query)
  ).rows;
const measure = (audienceMeasurement: boolean) =>
  payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { features: { audienceMeasurement } },
    overrideAccess: true,
  });

type Started = {
  isTransfer?: boolean;
  seats?: number;
  user?: ActingUser;
  promoCode?: string;
  price?: number;
};
const start = async (
  { isTransfer = false, seats = 2, user = buyer, promoCode = "", price = PRICE }: Started = {},
  client = stripe,
  now?: Date,
) => {
  const result = await startCompanyOrder(
    payload,
    client,
    site(),
    {
      user,
      sessionId,
      shownUnitPriceCents: price,
      order: {
        companyName: "Société Exemple",
        siren: "123456782",
        billingAddress: "1 rue de l’Exemple\n00000 Exempleville",
        contactName: "Prénom Exemple",
        participants: Array.from({ length: seats }, (_, index) => ({
          name: `Personne ${String(index)}`,
          email: `personne-${String(index)}@example.test`,
        })),
      },
      asked: { promoCode, member: false },
      ...(isTransfer && { transfer: { purchaseOrderNumber: null } }),
      home: HOME,
    },
    now,
  );
  if (!result.ok) {
    throw new Error(`refused: ${JSON.stringify(result)}`);
  }
  return result.companyOrderId;
};
const readOrder = (id: number): Promise<CompanyOrder> =>
  payload.findByID({ collection: "company-orders", id, depth: 0, overrideAccess: true });
const orderOf = async (companyOrderId: number): Promise<Order> => {
  const { orderReference } = await readOrder(companyOrderId);
  const { docs } = await payload.find({
    collection: "orders",
    where: { reference: { equals: orderReference } },
    depth: 0,
    overrideAccess: true,
  });
  if (docs[0] === undefined) {
    throw new Error("order missing");
  }
  return docs[0];
};
const saveStripeEvent = async (companyOrderId: number, type: "completed" | "expired") => {
  const order = await orderOf(companyOrderId);
  const { id } = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId.upwilling,
      eventId: `evt_funnel_${String(++sequence)}`,
      type: `checkout.session.${type}`,
      sessionId: "cs_test_funnel",
      orderReference: order.reference,
      paymentStatus: type === "completed" ? "paid" : "unpaid",
      amountCents: order.totalCents,
      currency: "eur",
    },
    overrideAccess: true,
  });
  return id;
};
const tell = async (companyOrderId: number, type: "completed" | "expired") =>
  processStripeEvent(payload, await saveStripeEvent(companyOrderId, type), [
    applyOrderToCompanySeats([]),
  ]);
const openForm = (changes: Partial<Parameters<typeof countOrderFormOpened>[1]> = {}, now?: Date) =>
  countOrderFormOpened(
    payload,
    { userId: buyer.id, sessionId, trainingId, userAgent: BROWSER, ...changes },
    now,
  );

const events = () => execute(sql`SELECT * FROM "analytics_events" ORDER BY "id"`);
const names = async () => (await events()).map(({ event_name }) => event_name);

async function whileBroken(during: () => Promise<void>): Promise<void> {
  await execute(sql`ALTER TABLE "analytics_events" RENAME TO "analytics_events_broken"`);
  try {
    await during();
  } finally {
    await execute(sql`ALTER TABLE "analytics_events_broken" RENAME TO "analytics_events"`);
  }
}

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
  const createBuyer = async (email: string) => {
    const user: unknown = await payload.db.create({
      collection: "users",
      data: { email, _verified: true },
    });
    return { ...(user as ActingUser), collection: "users" as const };
  };
  buyer = await createBuyer("acheteur-a@example.test");
  otherBuyer = await createBuyer("acheteur-b@example.test");
}, 120_000);

beforeEach(async () => {
  await measure(true);
  for (const collection of [
    "analytics-events",
    "seat-reservations",
    "company-orders",
    "stripe-events",
    "orders",
    "promo-codes",
    "payload-jobs",
  ] as const) {
    await payload.db.deleteMany({ collection, where: { id: { exists: true } } });
  }
  await execute(sql`DELETE FROM "rate_limits"`);
  await execute(sql`DELETE FROM "analytics_page_views"`);
  const startsAt = Date.now() + 30 * DAY_MS;
  const session = await payload.create({
    collection: "public-sessions",
    data: {
      training: trainingId,
      status: "open",
      startsAt: new Date(startsAt).toISOString(),
      startsAt_tz: "Europe/Paris",
      endsAt: new Date(startsAt + 8 * 3_600_000).toISOString(),
      endsAt_tz: "Europe/Paris",
      location: "Salle de test",
      capacity: 10,
      tenant: tenantId.upwilling,
    },
    depth: 0,
    overrideAccess: true,
  });
  sessionId = session.id;
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await payload.destroy();
});

describe("each step once", () => {
  it("from the form to the payment, whatever is repeated", async () => {
    await Promise.all([openForm(), openForm(), openForm()]);
    await openForm();
    const id = await start();
    await expect(start()).rejects.toThrow("alreadyPending");
    const resume = () =>
      resumeCompanyPayment(payload, stripe, site(), {
        user: buyer,
        companyOrderId: id,
        home: HOME,
      });
    expect(await resume()).toMatchObject({ ok: true });
    await tell(id, "completed");
    await tell(id, "completed");
    await tell(id, "expired");
    expect(await names()).toEqual([
      "order_form_opened",
      "order_placed",
      "order_payment_opened",
      "order_paid",
    ]);
    const about = { training: trainingId, session: sessionId };
    expect((await events()).map(({ properties }) => properties)).toEqual([
      about,
      { ...about, seats: 2, payment: "card", reduced: false },
      { ...about, seats: 2, payment: "card", reduced: false },
      { ...about, seats: 2, payment: "card", reduction: "none" },
    ]);
  });

  it("the form: again for another buyer or the next day, never for a robot", async () => {
    const now = new Date("2027-03-10T10:00:00Z");
    await openForm({}, now);
    await openForm({}, new Date("2027-03-10T20:00:00Z"));
    await openForm({ userId: otherBuyer.id }, now);
    await openForm({}, new Date("2027-03-11T10:00:00Z"));
    await openForm({ userAgent: "ExampleBot/1.0", userId: manager.id }, now);
    await openForm({ userAgent: null, userId: manager.id }, now);
    expect(await names()).toEqual(Array.from({ length: 3 }, () => "order_form_opened"));
  });

  it("a double click places one order", async () => {
    await Promise.allSettled([start(), start(), start()]);
    expect(await names()).toEqual(["order_placed", "order_payment_opened"]);
  });

  it("the payment page: when it opens at last, once, even for two clicks at once", async () => {
    const id = await start({}, STRIPE_DOWN);
    expect(await names()).toEqual(["order_placed"]);
    const resume = () =>
      resumeCompanyPayment(payload, stripe, site(), {
        user: buyer,
        companyOrderId: id,
        home: HOME,
      });
    await Promise.allSettled([resume(), resume()]);
    await resume();
    expect(await names()).toEqual(["order_placed", "order_payment_opened"]);
  });

  it("a payment whose job fails is counted when it succeeds, not before", async () => {
    const id = await start();
    const event = await saveStripeEvent(id, "completed");
    const failing = applyOrderToCompanySeats([() => Promise.reject(new Error("went away"))]);
    await expect(processStripeEvent(payload, event, [failing])).rejects.toThrow("went away");
    expect(await names()).not.toContain("order_paid");
    await processStripeEvent(payload, event, [applyOrderToCompanySeats([])]);
    expect((await names()).filter((name) => name === "order_paid")).toHaveLength(1);
  });
});

describe("how an order ends", () => {
  const last = async () => (await events()).at(-1);

  it("given up by the buyer, once", async () => {
    const id = await start();
    const cancel = () => cancelCompanyOrder(payload, stripe, site(), buyer, id);
    await cancel();
    await cancel();
    await tell(id, "expired");
    expect((await names()).filter((name) => name === "order_cancelled")).toHaveLength(1);
    expect(await last()).toMatchObject({
      event_name: "order_cancelled",
      properties: { reason: "given_up", reduced: false },
    });
  });

  it("not paid in time: the page's end, or the seats' deadline", async () => {
    await tell(await start(), "expired");
    expect((await last())?.properties).toMatchObject({ reason: "expired" });
    await start({}, STRIPE_DOWN, new Date(Date.now() - 25 * 3_600_000));
    await expireOverdueReservations(payload);
    await expireOverdueReservations(payload);
    const ended = (await events()).filter(({ event_name }) => event_name === "order_cancelled");
    expect(ended.map(({ properties }) => properties)).toMatchObject([
      { reason: "expired" },
      { reason: "expired" },
    ]);
  });

  it("the academy cancels the session: unpaid orders end, paid ones are owed back", async () => {
    await start();
    await tell(await start({ user: otherBuyer }), "completed");
    await payload.update({
      collection: "public-sessions",
      id: sessionId,
      data: { status: "cancelled" },
      depth: 0,
      user: manager,
      overrideAccess: false,
    });
    expect((await events()).slice(-2)).toMatchObject([
      { event_name: "order_cancelled", properties: { reason: "session_cancelled" } },
      {
        event_name: "order_to_refund",
        properties: { reason: "session_cancelled", reduction: "none" },
      },
    ]);
  });

  it("paid after its cancellation, or without its seats: to refund, never « paid »", async () => {
    const late = await start();
    await tell(late, "expired");
    await tell(late, "completed");
    expect((await last())?.properties).toMatchObject({ reason: "paid_after_cancellation" });
    const lost = await start({}, STRIPE_DOWN, new Date(Date.now() - 25 * 3_600_000));
    await tell(lost, "completed");
    expect((await last())?.properties).toMatchObject({ reason: "seats_lost" });
    expect(await names()).not.toContain("order_paid");
  });
});

describe("an order by transfer (Task 7.3)", () => {
  const placeTransfer = (user = buyer) => start({ isTransfer: true, user });

  it("has no payment page, and is paid once, when a manager records the money", async () => {
    const id = await placeTransfer();
    const { totalCents } = await readOrder(id);
    const receivedOn = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    const record = () =>
      recordTransfer(payload, id, { amountCents: totalCents, receivedOn, managerId: manager.id }, [
        applyOrderToCompanySeats([]),
      ]);
    await Promise.all([record(), record()]);
    expect(await events()).toMatchObject([
      { event_name: "order_placed", properties: { payment: "transfer" } },
      { event_name: "order_paid", properties: { payment: "transfer", reduction: "none" } },
    ]);
  });

  it("ends as given up by its buyer, or as not paid in time when a manager ends it", async () => {
    await cancelCompanyOrder(payload, stripe, site(), buyer, await placeTransfer());
    await cancelAwaitedTransfer(payload, await placeTransfer(otherBuyer), manager.id);
    const ended = (await events()).filter(({ event_name }) => event_name === "order_cancelled");
    expect(ended.map(({ properties }) => properties)).toMatchObject([
      { payment: "transfer", reason: "given_up" },
      { payment: "transfer", reason: "expired" },
    ]);
  });
});

describe("what is never stored", () => {
  it("nobody, no company, no code, no amount, no time; the kind of reduction only once paid", async () => {
    await payload.create({
      collection: "promo-codes",
      data: {
        code: "EXEMPLE10",
        label: "Offre Exemple",
        active: true,
        kind: "percent",
        percent: 10,
        endsAt: new Date(Date.now() + 10 * DAY_MS).toISOString(),
        endsAt_tz: "Europe/Paris",
        maxUses: 100,
        maxUsesPerAccount: 100,
        tenant: tenantId.upwilling,
      },
      overrideAccess: true,
    });
    const id = await start({ promoCode: "EXEMPLE10", price: 40_500 });
    await openForm();
    await tell(id, "completed");
    const stored = await events();
    expect(Object.keys(stored[0] ?? {}).sort()).toEqual([
      "event_name",
      "id",
      "occurred_at",
      "properties",
      "tenant_id",
    ]);
    const { reference } = await orderOf(id);
    const text = JSON.stringify(stored.map(({ properties }) => properties));
    for (const secret of [
      "example.test",
      "Exemple",
      "EXEMPLE10",
      "123456782",
      "40500",
      reference,
    ]) {
      expect(text).not.toContain(secret);
    }
    const allowed = ["training", "session", "seats", "payment", "reduced", "reduction", "reason"];
    for (const { properties, occurred_at, event_name } of stored) {
      expect(allowed).toEqual(expect.arrayContaining(Object.keys(properties as object)));
      expect(new Date(String(occurred_at)).toISOString()).toBe(eventDay(new Date()).toISOString());
      const told = "reduction" in (properties as object);
      expect(told, String(event_name)).toBe(event_name === "order_paid");
    }
    expect(stored.at(-1)?.properties).toMatchObject({ reduction: "code" });
    // The hash that stops a second count says nothing about who, and lasts a day.
    const keys = await execute(sql`SELECT "key" FROM "rate_limits"`);
    expect(keys.map(({ key }) => key)).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)]);
  });

  it("an unpaid order at the member rate never says so, before or after it is erased", async () => {
    const id = await start();
    await payload.db.updateOne({
      collection: "company-orders",
      id,
      data: { reductionKind: "member", reductionLabel: "Tarif membre", reductionUnitCents: 4_500 },
    });
    await tell(id, "expired");
    const cancelled = (await events()).at(-1);
    expect(cancelled?.properties).toMatchObject({ reduced: true });
    expect(JSON.stringify(cancelled)).not.toContain("member");
    await eraseUnpaidCompanyOrders(payload, new Date(Date.now() + 31 * DAY_MS));
    expect((await readOrder(id)).reductionKind ?? null).toBeNull();
  });
});

describe("counting never costs an order", () => {
  it("every step works while the events cannot be written", async () => {
    const warn = vi.spyOn(getLogger(), "warn");
    await whileBroken(async () => {
      await openForm();
      const paid = await start();
      await tell(paid, "completed");
      expect((await readOrder(paid)).status).toBe("confirmed");
      const cancelled = await start({ user: otherBuyer });
      expect(await cancelCompanyOrder(payload, stripe, site(), otherBuyer, cancelled)).toEqual({
        ok: true,
      });
    });
    expect(await names()).toEqual([]);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("analytics.record");
    expect(logged).not.toMatch(/example\.test|Exemple|123456782/);
  });

  it("the form too, when the table that avoids double counting is away", async () => {
    await execute(sql`ALTER TABLE "rate_limits" RENAME TO "rate_limits_broken"`);
    try {
      await expect(openForm()).resolves.toBeUndefined();
    } finally {
      await execute(sql`ALTER TABLE "rate_limits_broken" RENAME TO "rate_limits"`);
    }
    expect(await names()).toEqual([]);
  });

  it("counts nothing while the switch is off", async () => {
    await measure(false);
    await openForm();
    await tell(await start(), "completed");
    expect(await names()).toEqual([]);
  });
});

describe("the figures", () => {
  it("one month and one training, dated with the day the order was placed", async () => {
    const id = await start({ seats: 3 });
    // Placed on the last day of May in Paris; paid in June.
    await execute(
      sql`UPDATE "company_orders" SET "created_at" = '2027-05-31T21:00:00Z' WHERE "id" = ${id}`,
    );
    await tell(id, "completed");
    await execute(
      sql`UPDATE "analytics_events" SET "occurred_at" = '2027-05-31T12:00:00Z' WHERE "event_name" <> 'order_paid'`,
    );
    for (let index = 0; index < 12; index += 1) {
      const day = new Date("2027-05-10T10:00:00Z");
      await countPageView(payload, tenantId.upwilling, `/formations/${SEED_SESSION_TRAINING}`, day);
      await countPageView(payload, tenantId.upwilling, "/formations", day);
    }
    const trainings = await findFunnelTrainings(payload);
    const chosen = trainings.find((training) => training.id === trainingId) ?? null;
    const other = trainings.find((training) => training.id !== trainingId) ?? null;
    const may = await findPurchaseFunnel(payload, "2027-05", trainings, null);
    expect(may.steps.map(({ count }) => count)).toEqual([0, 1, 1, 1]);
    expect(may.paid.none).toEqual({ orders: 1, seats: 3 });
    expect(may.byTraining).toMatchObject([{ trainingId, placed: 1, paid: 1, unpaid: 0 }]);
    expect(may.pageViews).toBe(10);
    const one = await findPurchaseFunnel(payload, "2027-05", trainings, chosen);
    expect(one).toEqual({ ...may, byTraining: [] });
    const none = await findPurchaseFunnel(payload, "2027-05", trainings, other);
    expect(none.steps.every(({ count }) => count === 0)).toBe(true);
    expect(none.pageViews).toBe(0);
    const june = await findPurchaseFunnel(payload, "2027-06", trainings, null);
    expect(june.steps.every(({ count }) => count === 0)).toBe(true);
  });

  it("a page seen a few times is only « a few »", async () => {
    await countPageView(
      payload,
      tenantId.upwilling,
      `/formations/${SEED_SESSION_TRAINING}`,
      new Date("2027-05-10T10:00:00Z"),
    );
    const trainings = await findFunnelTrainings(payload);
    expect((await findPurchaseFunnel(payload, "2027-05", trainings, null)).pageViews).toBeNull();
  });

  it("disappear after 13 months, like every event", async () => {
    await openForm({}, new Date("2026-04-14T10:00:00Z"));
    expect(await deleteOldEvents(payload, new Date("2027-05-15T03:00:00Z"))).toBe(1);
    expect(await names()).toEqual([]);
  });
});

describe("who reads them", () => {
  const withRole = async (at: Site, role: "manager" | "editor") => {
    const email = `${role}.${at}.parcours@example.test`;
    await payload.create({
      collection: "users",
      data: {
        email,
        password: "synthetic-password-1",
        roles: ["staff"],
        tenants: [{ tenant: tenantId[at], role }],
        _verified: true,
      },
      overrideAccess: true,
    });
    return findActingUser(payload, email);
  };

  it("super admins and the academy's managers only", async () => {
    expect(await canReadPurchaseFunnel(await findActingUser(payload, SEED_ADMIN.email))).toBe(true);
    expect(await canReadPurchaseFunnel(await withRole("upwilling", "manager"))).toBe(true);
    const refused = [
      await withRole("upwilling", "editor"),
      await withRole("careerboost", "manager"),
      await withRole("careerboost", "editor"),
      await findActingUser(payload, SEED_TRAINER.email),
      await findActingUser(payload, SEED_PUBLIC.email),
      buyer,
      null,
    ];
    for (const user of refused) {
      expect(await canReadPurchaseFunnel(user), user?.email ?? "visitor").toBe(false);
    }
  });
});

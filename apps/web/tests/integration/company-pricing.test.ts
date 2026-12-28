import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import type Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, seed } from "../../scripts/seed-data";
import type { CompanyPricing } from "../../src/modules/catalog/company-orders/amounts";
import { eraseUnpaidCompanyOrders } from "../../src/modules/catalog/services/company-order-data";
import { applyOrderToCompanySeats } from "../../src/modules/catalog/services/company-order-payment";
import { findOwnCompanyOrders } from "../../src/modules/catalog/services/company-order-views";
import {
  cancelCompanyOrder,
  startCompanyOrder,
  type CompanyOrderRequest,
} from "../../src/modules/catalog/services/company-orders";
import { expireOverdueReservations } from "../../src/modules/catalog/services/seats";
import { processStripeEvent } from "../../src/modules/commerce/jobs/process-stripe-event";
import type * as StripeClientModule from "../../src/modules/commerce/services/stripe-client";
import config from "../../src/payload.config";
import type { CompanyOrder, Order, PromoCode, ReducedRate } from "../../src/payload-types";
import { type ActingUser, findActingUser, loadSiteIds, type Site } from "./support";

// Promo codes, member and group prices (Task 7.2, AC-10) against a real database. Stripe only records what it was asked:
// company-orders.test.ts covers the payment itself. People and companies are synthetic.
const request = vi.hoisted(() => ({ host: "upwilling.localhost:3000", ip: "203.0.113.1" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host, "x-real-ip": request.ip })),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
type Line = { quantity: number; price_data: { unit_amount: number } };
const charged = vi.hoisted((): { lines: Line[][] } => ({ lines: [] }));
const stripe = vi.hoisted(
  () =>
    ({
      checkout: {
        sessions: {
          create: ({ line_items }: { line_items: Line[] }) => {
            charged.lines.push(line_items);
            const id = `cs_test_${String(charged.lines.length)}`;
            return Promise.resolve({ id, url: `https://stripe.example.test/${id}` });
          },
          expire: () => Promise.resolve({}),
          retrieve: () => Promise.resolve({ status: "open" }),
        },
      },
    }) as unknown as Stripe,
);
vi.mock("../../src/modules/commerce/services/stripe-client", async (importOriginal) => ({
  ...(await importOriginal<typeof StripeClientModule>()),
  stripeFor: () => stripe,
}));

const { startCompanyOrderAction } =
  await import("../../src/modules/catalog/server/company-order-actions");

const DAY_MS = 86_400_000;
const PRICE = 45_050;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

let payload: Payload;
let trainingId: number;
let manager: ActingUser;
let number = 0;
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

const createSession = async (capacity = 20): Promise<number> => {
  const { id } = await payload.create({
    collection: "public-sessions",
    data: {
      training: trainingId,
      status: "open",
      startsAt: inDays(30).toISOString(),
      startsAt_tz: "Europe/Paris",
      endsAt: inDays(31).toISOString(),
      endsAt_tz: "Europe/Paris",
      location: "Salle de test",
      capacity,
      tenant: tenantId.upwilling,
    },
    depth: 0,
    overrideAccess: true,
  });
  return id;
};
const createCode = (changes: Partial<PromoCode> = {}) =>
  payload.create({
    collection: "promo-codes",
    data: {
      code: "RENTREE",
      label: "Offre de rentrée",
      active: true,
      kind: "percent",
      percent: 15,
      endsAt: inDays(10).toISOString(),
      endsAt_tz: "Europe/Paris",
      maxUses: 100,
      maxUsesPerAccount: 100,
      tenant: tenantId.upwilling,
      ...changes,
    },
    depth: 0,
    user: manager,
    overrideAccess: false,
  });
const setRates = (rates: Pick<ReducedRate, "memberPercent" | "groupRates">) =>
  payload.create({
    collection: "reduced-rates",
    data: { ...rates, tenant: tenantId.upwilling },
    depth: 0,
    user: manager,
    overrideAccess: false,
  });
const createMembership = (member: ActingUser, endsAt: Date) =>
  payload.create({
    collection: "memberships",
    data: {
      status: "active",
      member: member.id,
      planName: "Formule de test",
      amountCents: 1_000,
      durationMonths: 12,
      startsAt: inDays(-100).toISOString(),
      paidAt: inDays(-100).toISOString(),
      endsAt: endsAt.toISOString(),
      orderReference: `adhesion-test-${String(++number)}`,
      tenant: tenantId.careerboost,
    },
    depth: 0,
    overrideAccess: true,
  });

const company = (seats: number) => ({
  companyName: "Société Exemple",
  siren: "123456782",
  billingAddress: "1 rue de l’Exemple",
  contactName: "Prénom Exemple",
  participants: Array.from({ length: seats }, (_, index) => ({
    name: `Personne ${String(index)}`,
    email: `personne-${String(index)}@example.test`,
  })),
});
type Changes = Partial<Omit<CompanyOrderRequest, "asked" | "order">> & {
  seats?: number;
  promoCode?: string;
  member?: boolean;
};
const start = (
  sessionId: number,
  { seats = 1, promoCode = "", member = false, ...changes }: Changes = {},
  now?: Date,
) =>
  startCompanyOrder(
    payload,
    stripe,
    site(),
    {
      user: buyer(),
      sessionId,
      shownUnitPriceCents: PRICE,
      order: company(seats),
      asked: { promoCode, member },
      home: "http://upwilling.localhost:3000",
      ...changes,
    },
    now,
  );
/** 15 % of 450,50 €. */
const REDUCED = PRICE - 6_758;
const withCode = { promoCode: "rentree", shownUnitPriceCents: REDUCED };
const refusedCode = (code: string) => ({
  ok: false,
  reason: "reductionRefused",
  refused: { code },
});

const all = { sort: "id", depth: 0, pagination: false, overrideAccess: true } as const;
const companyOrders = async (): Promise<CompanyOrder[]> =>
  (await payload.find({ collection: "company-orders", ...all })).docs;
const orders = async (): Promise<Order[]> =>
  (await payload.find({ collection: "orders", ...all })).docs;
async function latest(): Promise<CompanyOrder> {
  const found = (await companyOrders()).at(-1);
  if (found === undefined) {
    throw new Error("no order");
  }
  return found;
}
/** Processes an event for the latest order, as if Stripe had sent it. */
async function tell(type: "completed" | "expired"): Promise<void> {
  const order = (await orders()).at(-1);
  if (order === undefined) {
    throw new Error("no order");
  }
  const { id } = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId.upwilling,
      eventId: `evt_pricing_${String(++number)}`,
      type: `checkout.session.${type}`,
      sessionId: "cs_test_pricing",
      orderReference: order.reference,
      paymentStatus: type === "completed" ? "paid" : "unpaid",
      amountCents: order.totalCents,
      currency: "eur",
    },
    overrideAccess: true,
  });
  await processStripeEvent(payload, id, [applyOrderToCompanySeats([])]);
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
  await payload.update({
    collection: "site-settings",
    id: settingsId.upwilling,
    data: { features: { companyOrders: true } },
    overrideAccess: true,
  });
  manager = await findActingUser(payload, SEED_STAFF.upwilling.email);
  for (let index = 0; index < 10; index += 1) {
    const user: unknown = await payload.db.create({
      collection: "users",
      data: { email: `acheteur-${String(index)}@example.test`, _verified: true },
    });
    buyers.push({ ...(user as ActingUser), collection: "users" });
  }
}, 120_000);

beforeEach(async () => {
  acting.user = buyer();
  charged.lines = [];
  for (const collection of [
    "seat-reservations",
    "company-orders",
    "stripe-events",
    "orders",
    "promo-codes",
    "reduced-rates",
    "memberships",
    "payload-jobs",
  ] as const) {
    await payload.db.deleteMany({ collection, where: { id: { exists: true } } });
  }
  await (
    payload.db as unknown as { drizzle: { execute: (q: unknown) => Promise<unknown> } }
  ).drizzle.execute(sql`DELETE FROM "rate_limits"`);
});

afterAll(async () => {
  await payload.destroy();
});

describe("a promo code", () => {
  it("reduces the price of each person: the order, commerce and Stripe agree to the cent", async () => {
    const { id: codeId } = await createCode({ code: " ren-tree " });
    expect(
      await start(await createSession(), { ...withCode, promoCode: "Ren-Tree", seats: 3 }),
    ).toMatchObject({
      ok: true,
    });
    expect(await latest()).toMatchObject({
      unitPriceCents: REDUCED,
      totalCents: 3 * REDUCED,
      reductionKind: "code",
      reductionLabel: "Offre de rentrée",
      reductionUnitCents: 6_758,
      reductionCode: "REN-TREE",
      promoCode: codeId,
    });
    const [order] = await orders();
    expect(order).toMatchObject({
      totalCents: 3 * REDUCED,
      items: [{ quantity: 3, unitPriceCents: REDUCED }],
    });
    expect(order?.items[0]?.label).toContain("(Offre de rentrée)");
    const asked = charged.lines[0] ?? [];
    expect(asked.reduce((sum, line) => sum + line.quantity * line.price_data.unit_amount, 0)).toBe(
      order?.totalCents,
    );
  });

  it("stays as it was on the orders made with it", async () => {
    const { id } = await createCode();
    await start(await createSession(), withCode);
    const before = await latest();
    await payload.update({
      collection: "promo-codes",
      id,
      data: { code: "AUTRE", label: "Autre", percent: 50, active: false },
      user: manager,
      overrideAccess: false,
    });
    expect(await latest()).toEqual(before);
    expect(await findOwnCompanyOrders(payload, site(), buyer(), before.id)).toMatchObject([
      { reduction: { kind: "code", label: "Offre de rentrée", unitCents: 6_758, code: "RENTREE" } },
    ]);
  });

  it("takes a fixed amount off, but never leaves nothing to pay", async () => {
    await createCode({ kind: "amount", percent: null, amountCents: 5_050 });
    await createCode({ code: "TOUT", kind: "amount", percent: null, amountCents: PRICE });
    const session = await createSession();
    expect(await start(session, { promoCode: "TOUT" })).toEqual(refusedCode("tooLow"));
    await start(session, { promoCode: "RENTREE", shownUnitPriceCents: 40_000, seats: 2 });
    expect(await latest()).toMatchObject({ totalCents: 80_000, reductionUnitCents: 5_050 });
  });

  it("is refused when unknown, stopped, too early, over or for another training", async () => {
    const other = await payload.find({
      collection: "trainings",
      where: { id: { not_equals: trainingId } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    });
    await createCode({ code: "ARRETE", active: false });
    await createCode({ code: "BIENTOT", startsAt: inDays(1).toISOString() });
    await createCode({ code: "AILLEURS", training: other.docs[0]?.id ?? 0 });
    await createCode();
    const session = await createSession();
    for (const promoCode of [
      "INCONNU",
      "ARRETE",
      "BIENTOT",
      "x",
      "' OR 1=1 --",
      "É".repeat(5000),
    ]) {
      expect(await start(session, { promoCode })).toEqual(refusedCode("invalid"));
    }
    expect(await start(session, { promoCode: "AILLEURS" })).toEqual(refusedCode("otherTraining"));
    expect(await start(session, withCode, inDays(10.1))).toEqual(refusedCode("invalid"));
    expect(await companyOrders()).toEqual([]);
    expect(await start(session, withCode, inDays(9.9))).toMatchObject({ ok: true });
  });

  it("of the association means nothing here, and cannot be made through the admin", async () => {
    const admin = await findActingUser(payload, SEED_ADMIN.email);
    const data = {
      code: "ASSO",
      label: "Autre site",
      active: true,
      kind: "percent" as const,
      percent: 15,
      endsAt: inDays(10).toISOString(),
      endsAt_tz: "Europe/Paris" as const,
      maxUses: 10,
      maxUsesPerAccount: 1,
      tenant: tenantId.careerboost,
    };
    await expect(
      payload.create({ collection: "promo-codes", data, user: admin, overrideAccess: false }),
    ).rejects.toMatchObject({ status: 400 });
    // Below the rules, as if one had slipped in.
    await payload.db.create({ collection: "promo-codes", data });
    expect(
      await start(await createSession(), { promoCode: "ASSO", shownUnitPriceCents: REDUCED }),
    ).toEqual(refusedCode("invalid"));
  });
});

describe("the uses of a code", () => {
  it("ten buyers at once in two sessions: never more than its limit", async () => {
    await createCode({ maxUses: 3 });
    const sessions = [await createSession(), await createSession()];
    const results = await Promise.all(
      buyers.map((user, index) => start(sessions[index % 2] ?? 0, { ...withCode, user })),
    );
    expect(results.filter(({ ok }) => ok)).toHaveLength(3);
    for (const result of results.filter(({ ok }) => !ok)) {
      expect(result).toEqual(refusedCode("exhausted"));
    }
    expect(await companyOrders()).toHaveLength(3);
  });

  it("one buyer at once in five sessions: never more than their own limit", async () => {
    await createCode({ maxUsesPerAccount: 2 });
    const sessions = await Promise.all(Array.from({ length: 5 }, () => createSession()));
    const results = await Promise.all(sessions.map((session) => start(session, withCode)));
    expect(results.filter(({ ok }) => ok)).toHaveLength(2);
    expect(results.filter(({ ok }) => !ok)[0]).toEqual(refusedCode("alreadyUsed"));
    expect(await start(sessions[0] ?? 0, { ...withCode, user: buyer(1) })).toMatchObject({
      ok: true,
    });
  });

  it("come back when the order is cancelled, expires or is refunded, not when it is paid", async () => {
    await createCode({ maxUses: 1 });
    const session = await createSession();
    const order = async (index: number) => {
      const result = await start(session, { ...withCode, user: buyer(index) });
      if (!result.ok) {
        throw new Error(`refused: ${result.reason}`);
      }
      return result.companyOrderId;
    };
    const taken = async () => {
      expect(await start(session, { ...withCode, user: buyer(9) })).toEqual(
        refusedCode("exhausted"),
      );
    };

    const given = await order(0);
    await taken();
    await cancelCompanyOrder(payload, stripe, site(), buyer(0), given);
    // The page of the cancelled order was paid after all: it is refunded, and takes no use back.
    await order(1);
    await tell("expired");
    await order(2);
    await expireOverdueReservations(payload, inDays(2));
    expect((await latest()).status).toBe("cancelled");
    await tell("completed");
    expect((await latest()).status).toBe("to_refund");
    await order(3);
    await tell("completed");
    expect((await latest()).status).toBe("confirmed");
    await taken();
    const { docs } = await payload.find({
      collection: "promo-codes",
      user: manager,
      overrideAccess: false,
    });
    expect(docs).toMatchObject([{ uses: 1 }]);
  });
});

describe("rates for members and groups", () => {
  it("the member rate needs an active membership, checked only when asked", async () => {
    await setRates({ memberPercent: 15 });
    const session = await createSession();
    const asMember = { member: true, shownUnitPriceCents: REDUCED };
    const notMember = { ok: false, reason: "reductionRefused", refused: { member: "notMember" } };
    expect(await start(session, asMember)).toEqual(notMember);
    await createMembership(buyer(1), inDays(100));
    expect(await start(session, asMember)).toEqual(notMember);

    await createMembership(buyer(), inDays(5));
    // Their membership ends, and the worker has not said so yet.
    expect(await start(session, asMember, inDays(5.1))).toEqual(notMember);
    expect(await start(session, { shownUnitPriceCents: REDUCED })).toEqual({
      ok: false,
      reason: "priceChanged",
    });
    expect(await start(session, asMember)).toMatchObject({ ok: true });
    expect(await latest()).toMatchObject({
      unitPriceCents: REDUCED,
      reductionKind: "member",
      reductionLabel: "Tarif membre Career Boost",
      reductionCode: null,
      promoCode: null,
    });
  });

  it("the group rate follows the people really sent, and the best reduction applies alone", async () => {
    await setRates({ memberPercent: 5, groupRates: [{ minSeats: 3, percent: 20 }] });
    await createCode({ maxUses: 1 });
    await createMembership(buyer(), inDays(100));
    const session = await createSession();
    const grouped = PRICE - 9_010;
    expect(await start(session, { seats: 2, shownUnitPriceCents: grouped })).toEqual({
      ok: false,
      reason: "priceChanged",
    });
    const everything = { promoCode: "RENTREE", member: true };
    await start(session, { ...everything, seats: 3, shownUnitPriceCents: grouped });
    expect(await latest()).toMatchObject({
      totalCents: 3 * grouped,
      reductionKind: "group",
      promoCode: null,
    });
    // The code was not used: it still is worth its only use.
    await start(session, { ...withCode, user: buyer(1), seats: 2 });
    expect(await latest()).toMatchObject({ reductionKind: "code", totalCents: 2 * REDUCED });
  });
});

describe("who manages the prices", () => {
  it("the academy's managers and super admins, nobody else", async () => {
    await createCode();
    await setRates({ memberPercent: 15 });
    const editor = await payload.create({
      collection: "users",
      data: {
        email: "redaction.tarifs@example.test",
        password: "synthetic-password-1",
        roles: ["staff"],
        tenants: [{ tenant: tenantId.upwilling, role: "editor" }],
        _verified: true,
      },
      overrideAccess: true,
    });
    const admin = await findActingUser(payload, SEED_ADMIN.email);
    const refused = await Promise.all(
      [editor.email, SEED_STAFF.careerboost.email, SEED_PUBLIC.email].map((email) =>
        findActingUser(payload, email),
      ),
    );
    for (const collection of ["promo-codes", "reduced-rates"] as const) {
      for (const user of [manager, admin]) {
        const { docs } = await payload.find({ collection, user, overrideAccess: false });
        expect(docs).toHaveLength(1);
      }
      for (const user of refused) {
        await expect(
          payload.find({ collection, user, overrideAccess: false }),
        ).rejects.toMatchObject({ status: 403 });
      }
      await expect(payload.find({ collection, overrideAccess: false })).rejects.toMatchObject({
        status: 403,
      });
    }
    await expect(setRates({ memberPercent: 20 })).rejects.toMatchObject({ status: 400 });
  });

  it("refuses impossible values, and keeps what orders and codes rely on", async () => {
    for (const changes of [
      { percent: 0 },
      { percent: 100 },
      { percent: 12.5 },
      { percent: null },
      { kind: "amount", amountCents: null },
      { maxUses: 0 },
      { code: "é!" },
      { startsAt: inDays(20).toISOString() },
    ] as Partial<PromoCode>[]) {
      await expect(createCode(changes)).rejects.toMatchObject({ status: 400 });
    }
    const rate = { minSeats: 3, percent: 10 };
    await expect(setRates({ groupRates: [rate, rate] })).rejects.toMatchObject({ status: 400 });
    const { id } = await createCode({ training: trainingId });
    await expect(createCode({ code: "rentree" })).rejects.toThrow();
    const unused = await createCode({ code: "ERREUR" });
    await start(await createSession(), withCode);
    const remove = (codeId: number) =>
      payload.delete({
        collection: "promo-codes",
        id: codeId,
        user: manager,
        overrideAccess: false,
      });
    await expect(remove(id)).rejects.toMatchObject({ status: 400 });
    await remove(unused.id);
    // The database, whoever writes.
    const { id: _id, participants: _participants, ...copy } = await latest();
    const again = (data: Partial<CompanyOrder>) =>
      payload.db.create({
        collection: "company-orders",
        data: {
          ...copy,
          buyer: buyer(1).id,
          orderReference: `session-${String(++number)}`,
          ...data,
        },
      });
    await expect(again({ reductionLabel: null })).rejects.toThrow();
    await expect(again({ reductionUnitCents: 0 })).rejects.toThrow();
    await expect(again({ reductionKind: "group" })).rejects.toThrow();
    await again({});
  });

  it("a training with a code of its own cannot be deleted: the code would become general", async () => {
    const source = await payload.findByID({
      collection: "trainings",
      id: trainingId,
      depth: 0,
      overrideAccess: true,
    });
    const { id: _id, ...copy } = source;
    const training = await payload.create({
      collection: "trainings",
      data: { ...copy, slug: "formation-a-supprimer" },
      overrideAccess: true,
    });
    const { id } = await createCode({ training: training.id });
    const remove = () =>
      payload.delete({
        collection: "trainings",
        id: training.id,
        user: manager,
        overrideAccess: false,
      });
    await expect(remove()).rejects.toMatchObject({ status: 400 });
    await payload.delete({ collection: "promo-codes", id, overrideAccess: true });
    await remove();
  });
});

describe("the form", () => {
  const post = (session: number, changes: Record<string, string> = {}) => {
    const { participants, ...fields } = company(1);
    const formData = new FormData();
    for (const [name, value] of Object.entries({
      ...fields,
      onBehalfOfCompany: "on",
      session: String(session),
      unitPriceCents: String(PRICE),
      participantName: participants[0]?.name ?? "",
      participantEmail: participants[0]?.email ?? "",
      ...changes,
    })) {
      formData.set(name, value);
    }
    return startCompanyOrderAction({ status: "idle" }, formData);
  };
  const pricing = (changes: Partial<CompanyPricing>) =>
    expect.objectContaining(changes) as CompanyPricing;

  it("works out the price without ordering, whatever else is still empty", async () => {
    await createCode();
    const session = await createSession();
    const answer = await post(session, { intent: "price", companyName: "", promoCode: "rentree" });
    expect(answer).toMatchObject({
      status: "priced",
      asked: { promoCode: "rentree", member: false },
      pricing: { code: { code: "RENTREE", label: "Offre de rentrée", value: { percent: 15 } } },
    });
    expect(await companyOrders()).toEqual([]);
  });

  it("a code typed but not applied: the new total is shown first, then ordered", async () => {
    await createCode();
    const session = await createSession();
    expect(await post(session, { promoCode: "RENTREE" })).toMatchObject({
      status: "error",
      message: expect.stringContaining("prix a changé") as string,
      pricing: { code: { code: "RENTREE" } },
    });
    expect(await companyOrders()).toEqual([]);
    await expect(
      post(session, { promoCode: "RENTREE", unitPriceCents: String(REDUCED) }),
    ).rejects.toMatchObject({ digest: expect.stringContaining("stripe.example.test") as string });
  });

  it("names the field of a refused reduction, and a forged price or reduction is not read", async () => {
    await setRates({ memberPercent: 15 });
    const session = await createSession();
    expect(
      await post(session, { promoCode: "INCONNU", member: "on", companyName: "" }),
    ).toMatchObject({
      status: "error",
      errors: {
        companyName: expect.any(String) as string,
        promoCode: expect.stringContaining("n’existe pas") as string,
        member: expect.stringContaining("adhésion") as string,
      },
      pricing: pricing({ code: null, isMember: false, memberPercent: 15 }),
    });
    expect(
      await post(session, { unitPriceCents: "50", isMember: "true", percent: "90" }),
    ).toMatchObject({ status: "error" });
    expect(await companyOrders()).toEqual([]);
  });

  it("allows thirty codes an hour per address, on every path", async () => {
    await createCode();
    const session = await createSession();
    for (let index = 0; index < 30; index += 1) {
      const intent: Record<string, string> = index % 2 === 0 ? { intent: "price" } : { siren: "1" };
      await post(session, { promoCode: `ESSAI-${String(index)}`, ...intent });
    }
    expect(await post(session, { promoCode: "RENTREE", intent: "price" })).toMatchObject({
      message: expect.stringContaining("Trop de tentatives") as string,
      pricing: null,
    });
    expect(await post(session, { intent: "price" })).toMatchObject({ status: "priced" });
  });
});

it("an unpaid order forgets that its buyer was a member", async () => {
  await setRates({ memberPercent: 15 });
  await createMembership(buyer(), inDays(100));
  await start(await createSession(), { member: true, shownUnitPriceCents: REDUCED });
  await tell("expired");
  expect(await eraseUnpaidCompanyOrders(payload, inDays(31))).toBe(1);
  expect(await latest()).toMatchObject({
    reductionKind: null,
    reductionLabel: null,
    reductionUnitCents: null,
    totalCents: REDUCED,
  });
});

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { getPayload, type Payload } from "payload";
import type Stripe from "stripe";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { SEED_HIDDEN_PLAN, SEED_PLANS } from "../../scripts/seed-membership";
import { startStripeSimulator, type StripeSimulator } from "../../scripts/stripe-simulator";
import {
  processStripeEvent,
  type OrderStatusHandler,
} from "../../src/modules/commerce/jobs/process-stripe-event";
import { PAYMENTS_QUEUE } from "../../src/modules/commerce/jobs/queue";
import { handleStripeWebhook } from "../../src/modules/commerce/server/stripe-webhook";
import { closePaymentPage } from "../../src/modules/commerce/services/checkout";
import { stripeFor } from "../../src/modules/commerce/services/stripe-client";
import { periodEnd } from "../../src/modules/membership/membership-dates";
import {
  anonymizeMemberships,
  exportMemberships,
} from "../../src/modules/membership/services/data-requests";
import { expireMemberships } from "../../src/modules/membership/services/expiry";
import { startMembership, type JoinRequest } from "../../src/modules/membership/services/join";
import { applyOrderToMembership } from "../../src/modules/membership/services/order-changes";
import {
  findMembershipOverview,
  findOpenPlans,
} from "../../src/modules/membership/services/overview";
import config from "../../src/payload.config";
import type { Membership, MembershipPlan, User } from "../../src/payload-types";

// Membership (Task 5.5) against a real database, the real `stripe` package and our Stripe simulator.
const request = { host: "careerboost.localhost:3000" };
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host })),
}));
const acting = vi.hoisted((): { user: unknown } => ({ user: null }));
vi.mock("../../src/modules/core/accounts/session", () => ({
  currentUser: () => Promise.resolve(acting.user),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const { joinAction } = await import("../../src/modules/membership/server/actions");

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };
const SECRET = "whsec_b";
const HANDLERS = [applyOrderToMembership];
const DAY_MS = 86_400_000;

let payload: Payload;
let app: Server;
let simulator: StripeSimulator;
let stripe: Stripe;
const tenantId = {} as Record<Site, number>;
const users = {} as Record<Site | "admin" | "public" | "trainer", ActingUser>;
let plans: MembershipPlan[];
let member: ActingUser;
let counter = 0;

const site = () => ({ tenant: "careerboost" as const, tenantId: tenantId.careerboost });
const asUser = (user: ActingUser | null) => ({ user, overrideAccess: false as const });

function plan(index: number): MembershipPlan {
  const found = plans[index];
  if (found === undefined) {
    throw new Error("seed plan missing");
  }
  return found;
}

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

const joinRequest = (overrides: Partial<JoinRequest> = {}): JoinRequest => ({
  user: member,
  planId: plan(0).id,
  name: "Membre Exemple",
  successUrl: "http://x.localhost/merci",
  cancelUrl: "http://x.localhost/annule",
  ...overrides,
});
const start = (overrides: Partial<JoinRequest> = {}, now?: Date, client = stripe) =>
  startMembership(payload, client, site(), joinRequest(overrides), now);
async function open(overrides: Partial<JoinRequest> = {}, now?: Date, client = stripe) {
  const result = await start(overrides, now, client);
  if (!result.ok) {
    throw new Error(`refused: ${result.reason}`);
  }
  return result.url;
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
async function pay(url: string): Promise<void> {
  await choose(url, "pay");
  await runJobs();
}

/** The person's memberships, oldest first. */
async function mine(): Promise<Membership[]> {
  const { docs } = await payload.find({
    collection: "memberships",
    where: { member: { equals: member.id } },
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs;
}
const states = async () =>
  (await mine()).map(({ status, toRefund }) => (toRefund === true ? "toRefund" : status));
async function nth(index: number): Promise<Membership> {
  const found = (await mine())[index];
  if (found === undefined) {
    throw new Error(`no membership number ${String(index)}`);
  }
  return found;
}

/** Stores an event for a membership's order, as the webhook would, without processing it. */
async function storeEvent(membership: Membership, type: string, paymentStatus = "paid") {
  const { id } = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId.careerboost,
      eventId: `evt_membership_${String(++counter)}`,
      type: `checkout.session.${type}`,
      sessionId: "cs_test_membership",
      orderReference: membership.orderReference,
      paymentStatus,
      amountCents: membership.amountCents,
      currency: "eur",
    },
    overrideAccess: true,
  });
  return id;
}
async function apply(membership: Membership, type: string, paymentStatus?: string) {
  await processStripeEvent(payload, await storeEvent(membership, type, paymentStatus), HANDLERS);
}

/** Stripe, except that closing or reading a page fails: the case where it is down at that moment. */
const cannotClose = () =>
  ({
    checkout: {
      sessions: {
        create: (...args: Parameters<Stripe["checkout"]["sessions"]["create"]>) =>
          stripe.checkout.sessions.create(...args),
        expire: () => Promise.reject(new Error("stripe is down")),
        retrieve: () => Promise.reject(new Error("stripe is down")),
      },
    },
  }) as unknown as Stripe;

/** Two unpaid memberships whose pages can both still be paid. */
async function twoOpenPages(): Promise<[Membership, Membership]> {
  await open();
  await open({ planId: plan(1).id }, undefined, cannotClose());
  expect(await states()).toEqual(["cancelled", "pending_payment"]);
  return [await nth(0), await nth(1)];
}

/** Moves a membership's period, as if it had been paid earlier. */
const setPeriod = (membership: Membership, startsAt: Date, endsAt: Date) =>
  payload.update({
    collection: "memberships",
    id: membership.id,
    data: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
    overrideAccess: true,
  });
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const tenant of tenants.docs) {
    tenantId[tenant.slug] = tenant.id;
  }
  await payload.update({
    collection: "users",
    where: { email: { equals: SEED_STAFF.careerboost.email } },
    data: { tenants: [{ tenant: tenantId.careerboost, role: "manager" }] },
    overrideAccess: true,
  });
  users.admin = await actingUser(SEED_ADMIN.email);
  users.public = await actingUser(SEED_PUBLIC.email);
  users.trainer = await actingUser(SEED_TRAINER.email);
  users.upwilling = await actingUser(SEED_STAFF.upwilling.email);
  users.careerboost = await actingUser(SEED_STAFF.careerboost.email);
  plans = (
    await payload.find({
      collection: "membership-plans",
      sort: "position",
      depth: 0,
      overrideAccess: true,
    })
  ).docs;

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
    accounts: [
      { site: "careerboost", secretKey: "sk_test_sim_careerboost", webhookSecret: SECRET },
    ],
    port: 0,
    webhook: { origin: `http://127.0.0.1:${String(port)}`, host: "hooks.localhost:3000" },
    delayMs: 0,
    retryMs: 0,
  });
  stripe = stripeFor("careerboost", {
    STRIPE_API_URL: simulator.origin,
    STRIPE_SECRET_KEY__CAREERBOOST: "sk_test_sim_careerboost",
  });
});

beforeEach(async () => {
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  // Somebody new for each test.
  const email = `membre-${String(++counter)}@example.test`;
  await payload.create({
    collection: "users",
    data: { email, password: "synthetic-password-1", name: "Membre Exemple", _verified: true },
    overrideAccess: true,
  });
  member = await actingUser(email);
});

afterAll(async () => {
  await simulator.close();
  await new Promise((resolve) => app.close(resolve));
  await payload.destroy();
});

describe("from the form to an active membership", () => {
  it.each(["pay", "pay-twice"])("%s: active for twelve months, once", async (action) => {
    await choose(await open(), action);
    // The page the person comes back to changes nothing: only the job does.
    expect(await states()).toEqual(["pending_payment"]);
    await runJobs();
    await runJobs();
    expect(await states()).toEqual(["active"]);
    const { startsAt, endsAt, paidAt, planName, amountCents } = await nth(0);
    expect(startsAt).toBe(paidAt);
    expect(endsAt).toBe(periodEnd(new Date(startsAt ?? ""), 12).toISOString());
    expect({ planName, amountCents }).toEqual({
      planName: SEED_PLANS[0].name,
      amountCents: SEED_PLANS[0].amountCents,
    });
  });

  it.each([
    ["abandon", ["cancelled"]],
    ["delayed-ko", ["cancelled"]],
    ["delayed-ok", ["active"]],
    ["decline", ["pending_payment"]],
  ])("%s ends %j", async (action, expected) => {
    await choose(await open(), action);
    await runJobs();
    await runJobs();
    expect(await states()).toEqual(expected);
  });

  it("can be tried again after a failure", async () => {
    await choose(await open(), "abandon");
    await runJobs();
    await pay(await open());
    expect(await states()).toEqual(["cancelled", "active"]);
  });

  it("five clicks at the same moment open one page for one membership", async () => {
    const urls = await Promise.all(Array.from({ length: 5 }, () => open()));
    expect(new Set(urls).size).toBe(1);
    expect(await states()).toEqual(["pending_payment"]);
  });

  it("saves the payment and the membership together, or neither", async () => {
    await open();
    const membership = await nth(0);
    const event = await storeEvent(membership, "completed");
    const failing: OrderStatusHandler = async (req, change) => {
      await applyOrderToMembership(req, change);
      throw new Error("the database went away");
    };
    await expect(processStripeEvent(payload, event, [failing])).rejects.toThrow("went away");
    expect(await states()).toEqual(["pending_payment"]);
    // The job runs again.
    await processStripeEvent(payload, event, HANDLERS);
    expect(await states()).toEqual(["active"]);
  });

  it("refuses a second membership while one is active", async () => {
    await pay(await open());
    expect(await start({ planId: plan(1).id })).toEqual({ ok: false, reason: "alreadyMember" });
    expect(await states()).toEqual(["active"]);
  });

  it("refuses a plan that is hidden, unknown, or asked for on the other site", async () => {
    const hidden = plans.find(({ name }) => name === SEED_HIDDEN_PLAN.name);
    for (const planId of [hidden?.id ?? 0, 999_999]) {
      expect(await start({ planId })).toEqual({ ok: false, reason: "planClosed" });
    }
    const academy = { tenant: "upwilling" as const, tenantId: tenantId.upwilling };
    expect(await startMembership(payload, stripe, academy, joinRequest())).toEqual({
      ok: false,
      reason: "planClosed",
    });
    expect(await mine()).toEqual([]);
  });

  it("does not wait for a delayed payment twice", async () => {
    await open();
    await apply(await nth(0), "completed", "unpaid");
    expect(await start()).toEqual({ ok: false, reason: "paymentInProgress" });
    expect(await start({ planId: plan(1).id })).toEqual({
      ok: false,
      reason: "paymentInProgress",
    });
    const overview = await findMembershipOverview(payload, tenantId.careerboost, member);
    expect(overview).toMatchObject({ canJoin: false, pending: { processing: true } });
  });
});

describe("counting for the audience report", () => {
  const measure = (audienceMeasurement: boolean) =>
    payload.update({
      collection: "site-settings",
      where: { tenant: { equals: tenantId.careerboost } },
      data: { features: { audienceMeasurement } },
      overrideAccess: true,
    });
  const events = async () => {
    const { docs } = await payload.find({
      collection: "analytics-events",
      sort: "id",
      depth: 0,
      overrideAccess: true,
    });
    return docs.map(({ eventName, properties }) => [eventName, properties]);
  };
  beforeEach(async () => {
    await payload.delete({ collection: "analytics-events", where: {}, overrideAccess: true });
    await measure(true);
  });
  afterEach(() => measure(false));

  it("one start and one payment, however often each is repeated; never the plan or the amount", async () => {
    await Promise.all([1, 2, 3].map(() => open()));
    expect(await events()).toEqual([["membership_checkout_started", {}]]);
    await choose(await open(), "pay-twice");
    await runJobs();
    await runJobs();
    expect(await states()).toEqual(["active"]);
    expect(await events()).toEqual([
      ["membership_checkout_started", {}],
      ["membership_activated", {}],
    ]);
  });

  it("nothing while « Mesure d’audience » is off, and the membership is given all the same", async () => {
    await measure(false);
    await pay(await open());
    expect(await states()).toEqual(["active"]);
    expect(await events()).toEqual([]);
  });
});

describe("choosing something else before paying", () => {
  it("closes the first page: only the new one can be paid", async () => {
    const first = await open();
    const second = await open({ planId: plan(1).id });
    expect(await (await fetch(first)).text()).toContain("n’est plus utilisable");
    await pay(second);
    expect(await states()).toEqual(["cancelled", "active"]);
    expect((await nth(1)).amountCents).toBe(plan(1).amountCents);
  });

  it.each([
    ["the payer's name", { name: "Autre Exemple" }],
    ["the plan's amount", {}],
  ])("a change of %s opens a new page too", async (what, overrides) => {
    const first = await open();
    const original = plan(0).amountCents;
    const setAmount = (amountCents: number) =>
      payload.update({
        collection: "membership-plans",
        id: plan(0).id,
        data: { amountCents },
        overrideAccess: true,
      });
    if (what === "the plan's amount") {
      await setAmount(original + 500);
    }
    try {
      expect(await open(overrides)).not.toBe(first);
      expect(await states()).toEqual(["cancelled", "pending_payment"]);
    } finally {
      await setAmount(original);
    }
  });

  it("a page older than a day is replaced", async () => {
    const first = await open();
    expect(await open({}, inDays(1.01))).not.toBe(first);
    expect(await states()).toEqual(["cancelled", "pending_payment"]);
  });

  it("closing arrives after the payment: nothing new is opened, the first plan is given", async () => {
    // Paid at Stripe, but our job has not run yet.
    await choose(await open(), "pay");
    expect(await start({ planId: plan(1).id })).toEqual({
      ok: false,
      reason: "paymentInProgress",
    });
    await runJobs();
    expect(await states()).toEqual(["active"]);
  });

  it("closing fails: the change goes through, and paying the new page is enough", async () => {
    const [, second] = await twoOpenPages();
    await apply(second, "completed");
    expect(await states()).toEqual(["cancelled", "active"]);
  });

  it("says what became of a page", async () => {
    const close = (reference: string) => closePaymentPage(payload, stripe, site(), reference);
    const url = await open();
    const { orderReference } = await nth(0);
    expect(await closePaymentPage(payload, cannotClose(), site(), orderReference)).toBe("unknown");
    expect(await close(orderReference)).toBe("closed");
    // Already closed at Stripe, although the order does not know yet.
    expect(await close(orderReference)).toBe("closed");
    expect((await choose(url, "pay")).status).toBe(200);
  });
});

describe("late money", () => {
  it("a late payment alone is given", async () => {
    await open();
    await apply(await nth(0), "expired", "unpaid");
    expect(await states()).toEqual(["cancelled"]);
    await apply(await nth(0), "async_payment_succeeded");
    expect(await states()).toEqual(["active"]);
  });

  it.each([
    ["the first page, then the second", [0, 1], ["active", "toRefund"]],
    ["the second page, then the first", [1, 0], ["toRefund", "active"]],
  ] as const)("both paid, %s: the later one is to refund", async (_name, order, expected) => {
    const pages = await twoOpenPages();
    await apply(pages[order[0]], "completed");
    const { endsAt } = await nth(order[0]);
    await apply(pages[order[1]], "completed");
    expect(await states()).toEqual(expected);
    // Neither replaced nor extended.
    expect((await nth(order[0])).endsAt).toBe(endsAt);
    const refund = await nth(order[1]);
    expect(refund).toMatchObject({ status: "cancelled", startsAt: null, endsAt: null });
    expect(refund.paidAt).toBeTruthy();
  });

  it("a late payment closes the choice that was still waiting", async () => {
    const [first] = await twoOpenPages();
    await apply(first, "completed");
    expect(await states()).toEqual(["active", "cancelled"]);
  });

  it("both paid at the same moment: exactly one is given", async () => {
    for (let round = 0; round < 5; round += 1) {
      const pages = await twoOpenPages();
      const events = await Promise.all(pages.map((page) => storeEvent(page, "completed")));
      await Promise.all(events.map((id) => processStripeEvent(payload, id, HANDLERS)));
      expect((await states()).sort()).toEqual(["active", "toRefund"]);
      await payload.delete({
        collection: "memberships",
        where: { member: { equals: member.id } },
        overrideAccess: true,
      });
    }
  });

  it("a payment for a deleted account is to refund", async () => {
    await open();
    const membership = await nth(0);
    await payload.delete({ collection: "users", id: member.id, overrideAccess: true });
    await apply(membership, "completed");
    expect(
      await payload.findByID({
        collection: "memberships",
        id: membership.id,
        depth: 0,
        overrideAccess: true,
      }),
    ).toMatchObject({ status: "cancelled", toRefund: true, member: null });
  });
});

describe("renewal and end", () => {
  async function memberEndingIn(days: number): Promise<Membership> {
    await pay(await open());
    await setPeriod(await nth(0), inDays(days - 365), inDays(days));
    return nth(0);
  }

  it("opens thirty days before the end and follows on without a gap", async () => {
    await memberEndingIn(31);
    expect(await start()).toEqual({ ok: false, reason: "alreadyMember" });
    const current = await memberUntil(20);
    await pay(await open());
    expect(await states()).toEqual(["active", "active"]);
    const renewal = await nth(1);
    expect(renewal.startsAt).toBe(current.endsAt);
    expect(renewal.endsAt).toBe(periodEnd(new Date(current.endsAt ?? ""), 12).toISOString());
    // Renewed: too early for another one.
    expect(await start()).toEqual({ ok: false, reason: "alreadyMember" });
  });
  async function memberUntil(days: number): Promise<Membership> {
    await setPeriod(await nth(0), inDays(days - 365), inDays(days));
    return nth(0);
  }

  it("two renewals of the same membership both paid: one is to refund", async () => {
    await memberEndingIn(10);
    await open();
    await open({ planId: plan(1).id }, undefined, cannotClose());
    const events = await Promise.all([
      storeEvent(await nth(1), "completed"),
      storeEvent(await nth(2), "completed"),
    ]);
    await Promise.all(events.map((id) => processStripeEvent(payload, id, HANDLERS)));
    expect((await states()).sort()).toEqual(["active", "active", "toRefund"]);
  });

  it("a one-month renewal can be renewed before it starts, once", async () => {
    const monthly = await payload.create({
      collection: "membership-plans",
      data: {
        name: "Mensuel (test)",
        amountCents: 500,
        durationMonths: 1,
        position: 9,
        active: true,
        tenant: tenantId.careerboost,
      },
      overrideAccess: true,
    });
    try {
      const planId = monthly.id;
      await pay(await open({ planId }));
      // The first one's last day: its renewal ends within the thirty days.
      await setPeriod(await nth(0), inDays(-29), inDays(0.5));
      await pay(await open({ planId }));
      const second = await nth(1);
      await setPeriod(second, inDays(0.5), inDays(29));

      await open({ planId });
      await open({ planId: plan(1).id }, undefined, cannotClose());
      await apply(await nth(2), "completed");
      expect(await states()).toEqual(["active", "active", "active", "cancelled"]);
      const third = await nth(2);
      expect(third.renewalOf).toBe(second.id);
      expect(third.startsAt).toBe((await nth(1)).endsAt);
      // The other page, still open, renews the same membership.
      await apply(await nth(3), "completed");
      expect(await states()).toEqual(["active", "active", "active", "toRefund"]);
    } finally {
      await payload.update({
        collection: "membership-plans",
        id: monthly.id,
        data: { active: false },
        overrideAccess: true,
      });
    }
  });

  it("a renewal paid after the end starts at the payment", async () => {
    await memberEndingIn(5);
    await open();
    await memberUntil(-1);
    await apply(await nth(1), "completed");
    expect(await states()).toEqual(["expired", "active"]);
    const renewal = await nth(1);
    expect(renewal.startsAt).toBe(renewal.paidAt);
  });

  it("an ended membership reads « expired » at once, and the daily step records it once", async () => {
    await memberEndingIn(-1);
    const overview = await findMembershipOverview(payload, tenantId.careerboost, member);
    expect(overview).toMatchObject({
      memberUntil: null,
      canJoin: true,
      memberships: [{ status: "expired" }],
    });
    expect(await states()).toEqual(["active"]);
    expect(await expireMemberships(payload)).toBe(1);
    expect(await states()).toEqual(["expired"]);
    expect(await expireMemberships(payload)).toBe(0);
    // And one can join again.
    await pay(await open());
    expect(await states()).toEqual(["expired", "active"]);
  });
});

describe("access and tenant isolation", () => {
  it("visitors and accounts see the plans on sale only, on the association's site only", async () => {
    const names = (await findOpenPlans(payload, tenantId.careerboost)).map(({ name }) => name);
    expect(names).toEqual(SEED_PLANS.map(({ name }) => name));
    expect(await findOpenPlans(payload, tenantId.upwilling)).toEqual([]);
    for (const user of [users.public, users.trainer, null]) {
      const { totalDocs } = await payload.find({
        collection: "membership-plans",
        ...asUser(user),
      });
      expect(totalDocs).toBe(SEED_PLANS.length);
    }
  });

  it("only the association's managers and super admins write plans, never for the academy", async () => {
    const data = { name: "Essai", amountCents: 500, durationMonths: 12, position: 9 };
    const create = (user: ActingUser | null, tenant: number) =>
      payload.create({
        collection: "membership-plans",
        data: { ...data, tenant },
        ...asUser(user),
      });
    for (const user of [users.upwilling, users.public, users.trainer, null]) {
      await expect(create(user, tenantId.careerboost)).rejects.toThrow();
      await expect(create(user, tenantId.upwilling)).rejects.toThrow();
    }
    await expect(create(users.admin, tenantId.upwilling)).rejects.toThrow("Career Boost");
    const created = await create(users.careerboost, tenantId.careerboost);
    // Off until somebody puts it on sale.
    expect(created.active).toBe(false);
    for (const amountCents of [0, 99, 10.5, -5]) {
      await expect(
        payload.update({
          collection: "membership-plans",
          id: created.id,
          data: { amountCents },
          ...asUser(users.careerboost),
        }),
      ).rejects.toThrow();
    }
  });

  it("people read their own memberships, the association's managers all, the academy none", async () => {
    await open();
    const { id } = await nth(0);
    const find = async (user: ActingUser | null) => {
      const { docs } = await payload.find({
        collection: "memberships",
        depth: 0,
        pagination: false,
        ...asUser(user),
      });
      return docs;
    };
    const own = await find(member);
    expect(own.map((doc) => doc.id)).toEqual([id]);
    for (const user of [users.careerboost, users.admin]) {
      const seen = (await find(user)).find((doc) => doc.id === id);
      expect(seen?.memberEmail).toBe(member.email);
    }
    for (const user of [users.upwilling, users.public, users.trainer]) {
      expect(await find(user)).toEqual([]);
    }
    await expect(find(null)).rejects.toThrow();
  });

  it("nobody writes a membership through the API, not even a super admin", async () => {
    await open();
    const { id, ...copy } = await nth(0);
    for (const user of [users.admin, users.careerboost, member, null]) {
      const collection = "memberships";
      const options = { collection, ...asUser(user) } as const;
      await expect(
        payload.update({ ...options, id, data: { status: "active" } }),
      ).rejects.toThrow();
      await expect(payload.delete({ ...options, id })).rejects.toThrow();
      await expect(
        payload.create({ ...options, data: { ...copy, orderReference: "adhesion-copie" } }),
      ).rejects.toThrow();
    }
    expect(await states()).toEqual(["pending_payment"]);
  });

  it("the database itself refuses a second pending or active membership", async () => {
    await open();
    const { id: _id, ...copy } = await nth(0);
    const again = (data: Partial<Membership>) =>
      payload.create({
        collection: "memberships",
        data: { ...copy, orderReference: `adhesion-double-${String(++counter)}`, ...data },
        overrideAccess: true,
      });
    await expect(again({})).rejects.toThrow();
    const active = {
      status: "active" as const,
      startsAt: inDays(0).toISOString(),
      endsAt: inDays(365).toISOString(),
      paidAt: inDays(0).toISOString(),
    };
    await again(active);
    await expect(again(active)).rejects.toThrow();
    // Active without a period.
    await expect(again({ status: "active", renewalOf: null })).rejects.toThrow();
  });
});

describe("a person's data", () => {
  it("exports their memberships; detaches the unpaid ones and keeps the paid ones", async () => {
    await choose(await open(), "abandon");
    await runJobs();
    await pay(await open());
    const exported = await exportMemberships(payload, tenantId.careerboost, member.id);
    expect(exported.map(({ status }) => status)).toEqual(["cancelled", "active"]);
    expect(await anonymizeMemberships(payload, tenantId.careerboost, member.id)).toEqual({
      anonymized: 1,
      kept: 1,
    });
    expect(await states()).toEqual(["active"]);
  });
});

describe("the form's server action", () => {
  const send = (values: Record<string, string>) => {
    const formData = new FormData();
    for (const [name, value] of Object.entries(values)) {
      formData.set(name, value);
    }
    return joinAction({ status: "idle" }, formData);
  };
  const valid = () => ({ plan: String(plan(0).id), name: "Membre Exemple", adult: "on" });
  const setSwitch = (membership: boolean | null) =>
    payload.update({
      collection: "site-settings",
      where: { tenant: { equals: tenantId.careerboost } },
      data: { features: { membership } },
      overrideAccess: true,
    });

  beforeEach(() => {
    acting.user = member;
    request.host = "careerboost.localhost:3000";
  });

  it("is closed until somebody opens it: missing and off both mean off", async () => {
    for (const value of [null, false]) {
      await setSwitch(value);
      expect(await send(valid())).toMatchObject({
        status: "error",
        message: expect.stringContaining("momentanément fermées") as string,
      });
    }
    expect(await mine()).toEqual([]);
  });

  it("once open, asks for a plan, a name and the declaration of age", async () => {
    await setSwitch(true);
    const { plan: planId, name, adult } = valid();
    for (const values of [
      { name, adult },
      { plan: "1; DROP", name, adult },
      { plan: planId, name: "  ", adult },
      { plan: planId, name },
    ]) {
      expect(await send(values)).toMatchObject({ status: "error" });
    }
    expect(await mine()).toEqual([]);
    // No Stripe key in the tests' environment: the person reads that payment is unavailable, nothing is created.
    expect(await send(valid())).toMatchObject({
      status: "error",
      message: expect.stringContaining("momentanément indisponible") as string,
      values: { name: "Membre Exemple", adult: true },
    });
    expect(await mine()).toEqual([]);
  });

  it("sends a visitor to the login page and does not exist on the academy's site", async () => {
    await setSwitch(true);
    acting.user = null;
    await expect(send(valid())).rejects.toMatchObject({
      digest: expect.stringContaining("/compte/connexion") as string,
    });
    acting.user = member;
    request.host = "upwilling.localhost:3000";
    await expect(send(valid())).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });
  });
});

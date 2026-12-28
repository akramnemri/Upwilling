import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import type Stripe from "stripe";
import type * as StripeClientModule from "../../src/modules/commerce/services/stripe-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { startStripeSimulator, type StripeSimulator } from "../../scripts/stripe-simulator";
import { getLogger } from "../../src/lib/logger";
import {
  processStripeEvent,
  type OrderStatusHandler,
} from "../../src/modules/commerce/jobs/process-stripe-event";
import { PAYMENTS_QUEUE } from "../../src/modules/commerce/jobs/queue";
import { handleStripeWebhook } from "../../src/modules/commerce/server/stripe-webhook";
import { openPaymentPage } from "../../src/modules/commerce/services/checkout";
import { lockOrder, updateLockedOrder } from "../../src/modules/commerce/services/orders";
import { stripeFor } from "../../src/modules/commerce/services/stripe-client";
import { inTransaction } from "../../src/modules/commerce/services/transaction";
import { checkPaymentSwitch } from "../../src/modules/core/legal-details";
import { TURNSTILE_VERIFY_URL } from "../../src/modules/core/anti-bot/turnstile";
import type { DonationValues } from "../../src/modules/membership/donations/rules";
import { startDonation } from "../../src/modules/membership/services/donate";
import { applyOrderToDonation } from "../../src/modules/membership/services/donation-order-changes";
import { issueReceipt, queueMissingReceipts } from "../../src/modules/membership/services/receipts";
import { eraseUnpaidDonors } from "../../src/modules/membership/services/unpaid-donors";
import config from "../../src/payload.config";
import type { Donation, Order } from "../../src/payload-types";
import { type ActingUser, findActingUser, loadSiteIds, type Site } from "./support";

// Donations (Task 5.6, CB-04) against a real database, the real `stripe` package and our Stripe simulator. Cloudflare's answer
// is replaced.
const request = vi.hoisted(() => ({ host: "", ip: "" }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: request.host, "x-real-ip": request.ip })),
}));
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));
/** What the action gets instead of a client made from the environment, which has no key. */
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
const realFetch = globalThis.fetch;
const siteverify = vi.fn(() => Promise.resolve(Response.json({ success: true })));
vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) =>
  args[0] === TURNSTILE_VERIFY_URL ? siteverify() : realFetch(...args),
);

const { donateAction } = await import("../../src/modules/membership/server/donation-actions");

const SECRET = "whsec_b";
const HANDLERS = [applyOrderToDonation];
const DAY_MS = 86_400_000;
const RETURN_TO = { successUrl: "http://x.localhost/merci", cancelUrl: "http://x.localhost/don" };

let payload: Payload;
let app: Server;
let simulator: StripeSimulator;
let stripe: Stripe;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
let counter = 0;
let eventNumber = 0;

const site = () => ({ tenant: "careerboost" as const, tenantId: tenantId.careerboost });
const donor = () => ({
  name: "Prénom Exemple",
  email: `donateur-${String(counter)}@example.test`,
  amountCents: 2_000,
});
const start = (client = stripe) => startDonation(payload, client, site(), donor(), RETURN_TO);
const runJobs = () => payload.jobs.run({ queue: PAYMENTS_QUEUE, limit: 100 });
async function choose(url: string, action: string): Promise<Response> {
  const response = await fetch(url, {
    method: "POST",
    body: new URLSearchParams({ action }),
    redirect: "manual",
  });
  await simulator.settled();
  return response;
}

const execute = async (query: ReturnType<typeof sql>) =>
  (
    await (
      payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
      }
    ).drizzle.execute(query)
  ).rows;

async function donations(): Promise<Donation[]> {
  const { docs } = await payload.find({
    collection: "donations",
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs;
}
async function orders(): Promise<Order[]> {
  const { docs } = await payload.find({
    collection: "orders",
    sort: "id",
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  return docs;
}
async function only<T>(list: Promise<T[]>): Promise<T> {
  const [first, ...others] = await list;
  if (first === undefined || others.length > 0) {
    throw new Error(`expected one, found ${String(others.length + (first === undefined ? 0 : 1))}`);
  }
  return first;
}
const states = async () => (await donations()).map(({ status }) => status);
const events = async () =>
  (await execute(sql`SELECT "event_name", "properties" FROM "analytics_events" ORDER BY "id"`)).map(
    (row) => [row.event_name, row.properties],
  );

const setSwitches = (
  donationsOpen: boolean | null,
  audienceMeasurement = true,
  where: Site = "careerboost",
) =>
  payload.update({
    collection: "site-settings",
    id: settingsId[where],
    data: { features: { donations: donationsOpen, audienceMeasurement } },
    overrideAccess: true,
  });

/** Stores an event for an order, as the webhook would, without processing it. */
async function storeEvent(order: Order, type: string, paymentStatus = "paid"): Promise<number> {
  const { id } = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId.careerboost,
      eventId: `evt_donation_${String(++eventNumber)}`,
      type: `checkout.session.${type}`,
      sessionId: "cs_test_donation",
      orderReference: order.reference,
      paymentStatus,
      amountCents: order.totalCents,
      currency: "eur",
    },
    overrideAccess: true,
  });
  return id;
}
const apply = async (order: Order, type: string, paymentStatus?: string) =>
  processStripeEvent(payload, await storeEvent(order, type, paymentStatus), HANDLERS);

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);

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
  counter += 1;
  request.host = "careerboost.localhost:3000";
  request.ip = "203.0.113.1";
  shared.stripe = stripe;
  siteverify.mockClear();
  siteverify.mockImplementation(() => Promise.resolve(Response.json({ success: true })));
  await setSwitches(true);
  for (const collection of [
    "donations",
    "stripe-events",
    "orders",
    "analytics-events",
    "payload-jobs",
  ] as const) {
    await payload.delete({ collection, where: {}, overrideAccess: true });
  }
  await execute(sql`DELETE FROM "rate_limits"`);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await simulator.close();
  await new Promise((resolve) => app.close(resolve));
  await payload.destroy();
});

describe("from the form to a recorded donation", () => {
  it.each(["pay", "pay-twice"])("%s: received once, counted once", async (action) => {
    const url = await start();
    const order = await only(orders());
    expect(order).toMatchObject({
      status: "awaiting_payment",
      totalCents: 2_000,
      customerName: donor().name,
      customerEmail: donor().email,
    });
    await choose(url, action);
    // The page the donor comes back to changes nothing: only the job does.
    expect(await states()).toEqual(["pending_payment"]);
    await runJobs();
    await runJobs();
    const donation = await only(donations());
    expect(donation).toMatchObject({
      status: "received",
      amountCents: 2_000,
      orderReference: order.reference,
      paidAt: (await only(orders())).paidAt,
    });
    // Neither the amount nor anything about the donor.
    expect(await events()).toEqual([
      ["donation_checkout_started", { kind: "one_off" }],
      ["donation_received", { kind: "one_off" }],
    ]);
  });

  it.each([
    ["abandon", "cancelled"],
    ["delayed-ko", "cancelled"],
    ["delayed-ok", "received"],
    ["decline", "pending_payment"],
  ])("%s ends %s", async (action, expected) => {
    await choose(await start(), action);
    await runJobs();
    await runJobs();
    expect(await states()).toEqual([expected]);
    expect((await events()).length).toBe(expected === "received" ? 2 : 1);
  });

  it("keeps no personal data on the donation", async () => {
    await start();
    const [row = {}] = await execute(sql`SELECT * FROM "donations"`);
    // Every column of the table: a new one must be thought about here.
    expect(Object.keys(row).sort()).toEqual([
      "amount_cents",
      "created_at",
      "id",
      "order_reference",
      "paid_at",
      "status",
      "tenant_id",
      "updated_at",
    ]);
  });

  it("counts nothing while « Mesure d’audience » is off, and still records the donation", async () => {
    await setSwitches(true, false);
    await choose(await start(), "pay");
    await runJobs();
    expect(await states()).toEqual(["received"]);
    expect(await events()).toEqual([]);
  });

  it("saves the order and the donation together, or neither", async () => {
    const create = payload.create.bind(payload);
    const spy = vi
      .spyOn(payload, "create")
      .mockImplementation((args: Parameters<typeof create>[0]) =>
        args.collection === "donations"
          ? Promise.reject(new Error("the database went away"))
          : create(args),
      );
    try {
      await expect(start()).rejects.toThrow("went away");
    } finally {
      spy.mockRestore();
    }
    expect(await orders()).toEqual([]);
  });

  it("saves the payment, the donation and its event together, or none", async () => {
    await start();
    const order = await only(orders());
    const event = await storeEvent(order, "completed");
    const failing: OrderStatusHandler = async (req, change) => {
      await applyOrderToDonation(req, change);
      throw new Error("the database went away");
    };
    await expect(processStripeEvent(payload, event, [failing])).rejects.toThrow("went away");
    expect(await states()).toEqual(["pending_payment"]);
    expect((await events()).length).toBe(1);
    // The job runs again, twice at once.
    await Promise.all([1, 2].map(() => processStripeEvent(payload, event, HANDLERS)));
    expect(await states()).toEqual(["received"]);
    expect((await events()).length).toBe(2);
  });

  it.each([
    ["expired, then paid", ["expired", "completed"]],
    ["paid, then expired", ["completed", "expired"]],
    ["refused, then paid", ["async_payment_failed", "async_payment_succeeded"]],
  ])("%s: money received always counts, once", async (_name, types) => {
    await start();
    const order = await only(orders());
    for (const type of types) {
      await apply(order, type);
    }
    expect(await states()).toEqual(["received"]);
    expect((await events()).filter(([name]) => name === "donation_received")).toHaveLength(1);
  });

  it("ignores the orders of other kinds and of the other site", async () => {
    await start();
    const { orderReference } = await only(donations());
    const change = { order: { id: 1, reference: orderReference }, status: "paid" as const };
    const paidAt = new Date();
    await inTransaction(payload, async (req) => {
      await applyOrderToDonation(req, { ...change, tenantId: tenantId.upwilling, paidAt });
      await applyOrderToDonation(req, {
        ...change,
        order: { id: 1, reference: "adhesion-synthetique" },
        tenantId: tenantId.careerboost,
        paidAt,
      });
    });
    expect(await states()).toEqual(["pending_payment"]);
  });

  it("when Stripe does not answer: nothing to pay, nothing counted", async () => {
    const down = {
      checkout: { sessions: { create: () => Promise.reject(new Error("stripe is down")) } },
    } as unknown as Stripe;
    await expect(start(down)).rejects.toThrow("momentanément indisponible");
    expect(await states()).toEqual(["pending_payment"]);
    expect(await events()).toEqual([]);
  });
});

describe("in production, while the association's details are missing", () => {
  const LEGAL = {
    entityName: "Association Exemple",
    address: "1 rue de l’Exemple\n00000 Exempleville",
    registration: "RNA W000000000",
  };
  const setLegal = (legal: Partial<Record<keyof typeof LEGAL, string | null>>) =>
    payload.update({
      collection: "site-settings",
      id: settingsId.careerboost,
      data: { legal },
      overrideAccess: true,
    });
  const startIn = (deployEnv: "production" | "recette" | "local") =>
    startDonation(payload, stripe, site(), donor(), RETURN_TO, deployEnv);

  it.each(["entityName", "address", "registration"] as const)(
    "without %s: refused in plain words, nothing created or counted",
    async (missing) => {
      await setLegal({ ...LEGAL, [missing]: "  " });
      await expect(startIn("production")).rejects.toMatchObject({
        name: "AppError",
        message: expect.stringContaining("momentanément fermés") as string,
      });
      expect(await orders()).toEqual([]);
      expect(await donations()).toEqual([]);
      expect(await events()).toEqual([]);
    },
  );

  it("with them, opens; outside production they are not needed", async () => {
    await setLegal(LEGAL);
    expect(await startIn("production")).toContain(simulator.origin);
    await setLegal({ entityName: null, address: null, registration: null });
    expect(await startIn("recette")).toContain(simulator.origin);
    expect(await startIn("local")).toContain(simulator.origin);
    expect(await states()).toEqual(["pending_payment", "pending_payment", "pending_payment"]);
  });

  it("a payment already made is recorded all the same", async () => {
    await setLegal(LEGAL);
    const url = await startIn("production");
    await setLegal({ entityName: null, address: null, registration: null });
    await choose(url, "pay");
    await runJobs();
    expect(await states()).toEqual(["received"]);
  });

  it("the switch says what to fill in", () => {
    expect(checkPaymentSwitch("les dons", true, {}, "production")).toContain("d’ouvrir les dons");
    expect(checkPaymentSwitch("les dons", true, LEGAL, "production")).toBe(true);
    expect(checkPaymentSwitch("les dons", false, {}, "production")).toBe(true);
    expect(checkPaymentSwitch("les dons", true, {}, "recette")).toBe(true);
  });
});

describe("the receipts of memberships", () => {
  it("leave a paid donation alone, without failing, even with the donor's name erased", async () => {
    await choose(await start(), "pay");
    await runJobs();
    const { id } = await only(orders());
    const later = new Date(Date.now() + DAY_MS);
    for (const customerName of [donor().name, null]) {
      await payload.update({
        collection: "orders",
        id,
        data: { customerName },
        overrideAccess: true,
      });
      expect(await issueReceipt(payload, id)).toBe(false);
      expect(await queueMissingReceipts(payload, later)).toBe(0);
    }
    expect((await payload.count({ collection: "receipts", overrideAccess: true })).totalDocs).toBe(
      0,
    );
  });
});

describe("the short life of the payment page", () => {
  const open = async (lifeMinutes: number) =>
    openPaymentPage(payload, stripe, site(), {
      reference: (await only(orders())).reference,
      ...RETURN_TO,
      lifeMinutes,
    });

  it("ends 35 minutes after the order, and reopening it gives the same page", async () => {
    const url = await start();
    const { createdAt, stripeSessionId } = await only(orders());
    const session = await stripe.checkout.sessions.retrieve(stripeSessionId ?? "");
    expect(session.expires_at).toBe(Math.floor(Date.parse(createdAt) / 1000) + 35 * 60);
    expect(await open(35)).toBe(url);
  });

  it("cannot be paid any more after that, and the donation ends « Abandonné »", async () => {
    const url = await start();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 36 * 60_000 });
    expect((await choose(url, "pay")).status).toBe(200);
    vi.useRealTimers();
    await simulator.settled();
    await runJobs();
    expect(await states()).toEqual(["cancelled"]);
  });

  it("is refused by us when too little time is left, and by the simulator as by Stripe", async () => {
    await start();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 6 * 60_000 });
    await expect(open(35)).rejects.toThrow("trop ancienne");
    vi.useRealTimers();
    for (const minutes of [29, 24 * 60 + 5]) {
      await expect(
        stripe.checkout.sessions.create({
          mode: "payment",
          success_url: "http://x.test",
          cancel_url: "http://x.test",
          expires_at: Math.floor(Date.now() / 1000) + minutes * 60,
          line_items: [
            {
              quantity: 1,
              price_data: { currency: "eur", unit_amount: 500, product_data: { name: "A" } },
            },
          ],
        }),
      ).rejects.toThrow("expires_at");
    }
  });
});

describe("the form's server action", () => {
  const valid: DonationValues & { "cf-turnstile-response": string } = {
    amount: "50",
    otherAmount: "",
    name: "Prénom Exemple",
    email: "donatrice@example.test",
    "cf-turnstile-response": "synthetic-token",
  };
  const send = (overrides: Partial<typeof valid> = {}) => {
    const formData = new FormData();
    for (const [name, value] of Object.entries({ ...valid, ...overrides })) {
      formData.set(name, value);
    }
    return donateAction({ status: "idle" }, formData);
  };
  /** Next.js's redirect, address included: redirect() works by throwing. */
  async function sentTo(): Promise<string> {
    try {
      const state = await send();
      throw new Error(`refused: ${JSON.stringify(state)}`);
    } catch (error) {
      const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
      if (!digest.startsWith("NEXT_REDIRECT")) {
        throw error;
      }
      return digest;
    }
  }
  const nothingSaved = async () => {
    expect(await donations()).toEqual([]);
    expect(await orders()).toEqual([]);
  };

  it("sends the donor to Stripe's page, without an account, with addresses that hold nothing", async () => {
    expect(await sentTo()).toContain(simulator.origin);
    const order = await only(orders());
    expect(order).toMatchObject({ totalCents: 5_000, customerEmail: valid.email });
    const session = await stripe.checkout.sessions.retrieve(order.stripeSessionId ?? "");
    expect(session).toMatchObject({
      success_url: "http://careerboost.localhost:3000/don/merci",
      cancel_url: "http://careerboost.localhost:3000/don",
    });
  });

  it.each([null, false])("is closed while the switch is %s", async (value) => {
    await setSwitches(value);
    expect(await send()).toMatchObject({
      status: "error",
      message: expect.stringContaining("momentanément fermés") as string,
      values: { name: valid.name, amount: "50" },
    });
    await nothingSaved();
  });

  it("does not exist on the academy's site, even with its switch on", async () => {
    await setSwitches(true, false, "upwilling");
    request.host = "upwilling.localhost:3000";
    await expect(send()).rejects.toMatchObject({
      digest: expect.stringContaining("404") as string,
    });
    await nothingSaved();
  });

  it("refuses what the browser should never send, and counts none of it as an attempt", async () => {
    for (const overrides of [
      { amount: "1" },
      { amount: "other", otherAmount: "1e3" },
      { amount: "20", otherAmount: "500" },
      { name: "" },
      { email: "pas-une-adresse" },
    ]) {
      expect(await send(overrides)).toMatchObject({ status: "error" });
    }
    await nothingSaved();
    expect(await execute(sql`SELECT * FROM "rate_limits"`)).toEqual([]);
    expect(siteverify).not.toHaveBeenCalled();
  });

  it("refuses a robot, and when Cloudflare does not answer", async () => {
    expect(await send({ "cf-turnstile-response": "" })).toMatchObject({
      message: expect.stringContaining("anti-robot") as string,
    });
    siteverify.mockImplementation(() => Promise.resolve(Response.json({ success: false })));
    expect(await send()).toMatchObject({
      message: expect.stringContaining("anti-robot") as string,
    });
    siteverify.mockImplementation(() => Promise.reject(new Error("network down (synthetic)")));
    expect(await send()).toMatchObject({
      message: expect.stringContaining("ne répond pas") as string,
    });
    await nothingSaved();
  });

  it("allows five pages an hour per address", async () => {
    for (let page = 0; page < 5; page += 1) {
      await sentTo();
    }
    expect(await send()).toMatchObject({
      message: expect.stringContaining("Trop de tentatives") as string,
    });
    request.ip = "203.0.113.2";
    await sentTo();
    expect(await donations()).toHaveLength(6);
  });

  it("allows sixty pages an hour for the whole site, says so in the log, and robots do not use them up", async () => {
    const warn = vi.spyOn(getLogger(), "warn");
    const from = (index: number) => {
      request.ip = `198.51.100.${String(index)}`;
    };
    try {
      siteverify.mockImplementation(() => Promise.resolve(Response.json({ success: false })));
      from(200);
      await send();
      siteverify.mockImplementation(() => Promise.resolve(Response.json({ success: true })));
      for (let page = 1; page <= 60; page += 1) {
        from(page);
        await sentTo();
      }
      warn.mockClear();
      from(61);
      expect(await send()).toMatchObject({
        message: expect.stringContaining("Trop de tentatives") as string,
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toMatchObject({
        operation: "form.siteLimit",
        tenant: "careerboost",
      });
    } finally {
      warn.mockRestore();
    }
    expect(await donations()).toHaveLength(60);
  }, 120_000);

  it("a failure is logged without the donor's name or address", async () => {
    shared.stripe = {
      checkout: {
        sessions: {
          create: () => Promise.reject(new Error(`no such email ${valid.email} ${valid.name}`)),
        },
      },
    };
    const error = vi.spyOn(getLogger(), "error");
    expect(await send()).toMatchObject({
      message: expect.stringContaining("momentanément indisponible") as string,
    });
    const logged = JSON.stringify(error.mock.calls);
    error.mockRestore();
    expect(logged).toContain("donation.start");
    expect(logged).not.toMatch(/donatrice|Prénom/);
  });
});

describe("who reads the donations", () => {
  it("the association's managers and super admins; nobody else, and nobody writes", async () => {
    for (const [email, tenant] of [
      ["responsable.careerboost@example.test", tenantId.careerboost],
      ["responsable.upwilling@example.test", tenantId.upwilling],
    ] as const) {
      await payload.create({
        collection: "users",
        data: {
          email,
          password: "synthetic-password-1",
          roles: ["staff"],
          tenants: [{ tenant, role: "manager" }],
          _verified: true,
        },
        overrideAccess: true,
      });
    }
    await start();
    const { id, ...copy } = await only(donations());
    const user = (email: string) => findActingUser(payload, email);
    const as = (acting: ActingUser | undefined) =>
      ({
        collection: "donations",
        overrideAccess: false,
        ...(acting === undefined ? {} : { user: acting }),
      }) as const;
    const manager = await user("responsable.careerboost@example.test");
    const admin = await user(SEED_ADMIN.email);
    for (const reader of [manager, admin]) {
      expect((await payload.find(as(reader))).docs.map((doc) => doc.id)).toEqual([id]);
    }
    const refused = [
      await user("responsable.upwilling@example.test"),
      await user(SEED_STAFF.careerboost.email), // editor in the seed
      await user(SEED_STAFF.upwilling.email),
      await user(SEED_TRAINER.email),
      await user(SEED_PUBLIC.email),
      undefined,
    ];
    for (const reader of refused) {
      await expect(payload.find(as(reader))).rejects.toMatchObject({ status: 403 });
      await expect(payload.count(as(reader))).rejects.toMatchObject({ status: 403 });
    }
    for (const writer of [manager, admin, ...refused]) {
      await expect(
        payload.create({ ...as(writer), data: { ...copy, orderReference: "don-copie" } }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        payload.update({ ...as(writer), id, data: { status: "received" } }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(payload.delete({ ...as(writer), id })).rejects.toMatchObject({ status: 403 });
    }
    expect(await states()).toEqual(["pending_payment"]);
  });

  it("the database itself refuses a received donation without a date, and a second one for an order", async () => {
    await start();
    const { id: _id, ...copy } = await only(donations());
    const again = (data: Partial<Donation>) =>
      payload.create({
        collection: "donations",
        data: { ...copy, orderReference: `don-double-${String(++eventNumber)}`, ...data },
        overrideAccess: true,
      });
    await expect(again({ status: "received" })).rejects.toThrow();
    await expect(again({ paidAt: new Date().toISOString() })).rejects.toThrow();
    await expect(again({ amountCents: 0 })).rejects.toThrow();
    await expect(again({ orderReference: copy.orderReference })).rejects.toThrow();
  });
});

describe("erasing the people who never paid", () => {
  const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

  it("after thirty days, once; the donation stays", async () => {
    await choose(await start(), "abandon");
    await runJobs();
    expect(await eraseUnpaidDonors(payload, inDays(29.9))).toBe(0);
    expect((await only(orders())).customerEmail).toBe(donor().email);
    expect(await eraseUnpaidDonors(payload, inDays(30.1))).toBe(1);
    expect(await only(orders())).toMatchObject({ customerName: null, customerEmail: null });
    expect(await states()).toEqual(["cancelled"]);
    expect(await eraseUnpaidDonors(payload, inDays(31))).toBe(0);
  });

  it("never touches a paid donation, one still waiting, or another kind of order", async () => {
    for (const [type, paymentStatus] of [
      ["completed", "paid"],
      ["completed", "unpaid"],
      [undefined, undefined],
    ] as const) {
      await start();
      const order = (await orders()).at(-1);
      if (order !== undefined && type !== undefined) {
        await apply(order, type, paymentStatus);
      }
    }
    const { id: _id, items, ...order } = (await orders())[0] as Order;
    await payload.create({
      collection: "orders",
      // Contains the prefix without starting with it.
      data: {
        ...order,
        items: items.map(({ id: _lineId, ...line }) => line),
        reference: "adhesion-don-1",
        status: "cancelled",
        paidAt: null,
      },
      overrideAccess: true,
    });
    const before = await orders();
    expect(before.map(({ status }) => status)).toEqual([
      "paid",
      "processing",
      "awaiting_payment",
      "cancelled",
    ]);
    const warn = vi.spyOn(getLogger(), "warn");
    expect(await eraseUnpaidDonors(payload, inDays(400))).toBe(0);
    // The two still waiting: something is wrong with them after so long.
    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
      { operation: "donation.eraseUnpaidDonors", undecided: 2 },
    ]);
    warn.mockRestore();
    expect(await orders()).toEqual(before);
  });

  it("a payment arriving at the same moment wins: nothing is erased", async () => {
    await start();
    const order = await only(orders());
    await apply(order, "expired", "unpaid");
    let erasing: Promise<number> | undefined;
    await inTransaction(payload, async (req) => {
      const locked = await lockOrder(req, tenantId.careerboost, order.reference);
      await updateLockedOrder(req, locked, { status: "paid", paidAt: new Date().toISOString() });
      erasing = eraseUnpaidDonors(payload, inDays(31));
      // Commits only once the erasing is stuck behind this change.
      await vi.waitFor(
        async () => {
          expect(
            await execute(
              sql`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
            ),
          ).not.toEqual([]);
        },
        { timeout: 5_000, interval: 25 },
      );
    });
    expect(await erasing).toBe(0);
    expect(await only(orders())).toMatchObject({ status: "paid", customerEmail: donor().email });
  });

  it("a payment arriving after the erasing is still recorded", async () => {
    await start();
    const order = await only(orders());
    await apply(order, "expired", "unpaid");
    expect(await eraseUnpaidDonors(payload, inDays(31))).toBe(1);
    await apply(order, "completed");
    expect(await states()).toEqual(["received"]);
    expect(await only(orders())).toMatchObject({ status: "paid", customerEmail: null });
  });
});

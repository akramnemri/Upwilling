import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { startStripeSimulator, type StripeSimulator } from "../../scripts/stripe-simulator";
import { withErrorHandling } from "../../src/lib/http/route-handler";
import { processStripeEvent } from "../../src/modules/commerce/jobs/process-stripe-event";
import { PAYMENTS_QUEUE } from "../../src/modules/commerce/jobs/queue";
import { handleStripeWebhook } from "../../src/modules/commerce/server/stripe-webhook";
import { openPaymentPage } from "../../src/modules/commerce/services/checkout";
import { anonymizeOrders, exportOrders } from "../../src/modules/commerce/services/data-requests";
import {
  assertSiteMaySell,
  DEFAULT_LEGAL_SETTINGS,
  findLegalSettings,
} from "../../src/modules/commerce/services/legal-settings";
import {
  lockOrder,
  placeOrder,
  updateLockedOrder,
  type NewOrder,
} from "../../src/modules/commerce/services/orders";
import { stripeFor } from "../../src/modules/commerce/services/stripe-client";
import { inTransaction } from "../../src/modules/commerce/services/transaction";
import config from "../../src/payload.config";
import type { Order, User } from "../../src/payload-types";

// Payment core (ADR-011) against a real database, the real `stripe` package and our Stripe simulator.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };
const SITES: readonly Site[] = ["upwilling", "careerboost"];
const SECRETS: Record<Site, string> = { upwilling: "whsec_a", careerboost: "whsec_b" };
const RECORDS = ["orders", "stripe-events"] as const;

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const users = {} as Record<Site | "admin" | "public" | "trainer", ActingUser>;
let counter = 0;

const siteOf = (tenant: Site) => ({ tenant, tenantId: tenantId[tenant] });
const asUser = (user: ActingUser | null) => ({ user, overrideAccess: false as const });

async function actingUser(email: string): Promise<ActingUser> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  if (docs[0] === undefined) {
    throw new Error(`seed user ${email} is missing`);
  }
  return { ...docs[0], collection: "users" };
}

const newOrder = (overrides: Partial<NewOrder> = {}): NewOrder => ({
  reference: `order-test-${String(++counter)}`,
  customer: { name: "Cliente Exemple", email: "cliente@example.test" },
  items: [{ label: "Article d’essai", quantity: 2, unitPriceCents: 45_050 }],
  ...overrides,
});
const place = (site: Site = "upwilling", overrides: Partial<NewOrder> = {}) =>
  placeOrder(payload, siteOf(site), newOrder(overrides));
const reload = (order: Order) =>
  payload.findByID({ collection: "orders", id: order.id, depth: 0, overrideAccess: true });
const runJobs = () => payload.jobs.run({ queue: PAYMENTS_QUEUE, limit: 100 });
const count = async (collection: "stripe-events" | "payload-jobs") =>
  (await payload.count({ collection, overrideAccess: true })).totalDocs;

type EventOptions = {
  type?: string;
  paymentStatus?: string;
  amount?: number;
  tenant?: Site;
  livemode?: boolean;
};
const eventBody = (order: Order, options: EventOptions = {}) =>
  JSON.stringify({
    id: `evt_test_${String(++counter)}`,
    object: "event",
    livemode: options.livemode ?? false,
    type: `checkout.session.${options.type ?? "completed"}`,
    data: {
      object: {
        id: `cs_test_${String(order.id)}`,
        object: "checkout.session",
        payment_status: options.paymentStatus ?? "paid",
        amount_total: options.amount ?? order.totalCents,
        currency: "eur",
        metadata: { orderReference: order.reference, tenant: options.tenant ?? "upwilling" },
      },
    },
  });

type Delivery = {
  site?: Site;
  secret?: string;
  signedBody?: string;
  timestamp?: number;
  deployEnv?: "local" | "production";
};
/** Delivers a body as Stripe would. `signedBody` and `secret` let a test sign something else. */
function deliver(body: string, options: Delivery = {}): Promise<Response> {
  const site = options.site ?? "upwilling";
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload: options.signedBody ?? body,
    secret: options.secret ?? SECRETS[site],
    ...(options.timestamp === undefined ? {} : { timestamp: options.timestamp }),
  });
  return receive(
    new Request(`http://hooks.localhost/api/webhooks/stripe/${site}`, {
      method: "POST",
      body,
      headers: { "stripe-signature": signature },
    }),
    site,
    options.deployEnv,
  );
}
const receive = (request: Request, site: Site, deployEnv: Delivery["deployEnv"] = "local") =>
  withErrorHandling("test", (incoming) =>
    handleStripeWebhook(incoming, {
      payload,
      site: siteOf(site),
      webhookSecret: SECRETS[site],
      deployEnv,
    }),
  )(request);

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const tenant of tenants.docs) {
    tenantId[tenant.slug] = tenant.id;
  }
  // The seed's Career Boost volunteer is an editor; a manager is the harder case for isolation.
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
});

beforeEach(async () => {
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  await payload.delete({ collection: "stripe-events", where: {}, overrideAccess: true });
});

afterAll(async () => {
  await payload.destroy();
});

describe("placing an order", () => {
  it("computes the total itself and waits for the payment", async () => {
    const order = await place("upwilling", {
      items: [
        { label: "A", quantity: 3, unitPriceCents: 1_999 },
        { label: "B", quantity: 1, unitPriceCents: 1 },
      ],
    });
    expect(order).toMatchObject({ totalCents: 5_998, status: "awaiting_payment", currency: "eur" });
  });

  it("gives one order for a double click, and refuses the same reference with other content", async () => {
    const input = newOrder();
    const orders = await Promise.all(
      Array.from({ length: 5 }, () => placeOrder(payload, siteOf("upwilling"), input)),
    );
    expect(new Set(orders.map(({ id }) => id)).size).toBe(1);
    const cheaper = { ...input, items: [{ label: "A", quantity: 1, unitPriceCents: 1 }] };
    await expect(placeOrder(payload, siteOf("upwilling"), cheaper)).rejects.toThrow("a changé");
  });

  it.each([
    ["a negative price", { items: [{ label: "A", quantity: 1, unitPriceCents: -5 }] }],
    ["half a cent", { items: [{ label: "A", quantity: 1, unitPriceCents: 10.5 }] }],
    ["no line", { items: [] }],
    ["a bad address", { customer: { name: "A", email: "nope" } }],
  ])("refuses %s", async (_name, overrides) => {
    await expect(place("upwilling", overrides)).rejects.toThrow("Commande invalide");
  });
});

describe("webhook to paid order", () => {
  it("stores the event and answers; the job then marks the order paid", async () => {
    const order = await place();
    expect((await deliver(eventBody(order))).status).toBe(200);
    // Nothing is applied during the request itself.
    expect((await reload(order)).status).toBe("awaiting_payment");
    await runJobs();
    const paid = await reload(order);
    expect(paid.status).toBe("paid");
    expect(paid.paidAt).toBeTruthy();
  });

  it("applies an event delivered again only once, before and after its job", async () => {
    const order = await place();
    const body = eventBody(order);
    await deliver(body);
    expect((await deliver(body)).status).toBe(200);
    expect(await count("payload-jobs")).toBe(1);
    await runJobs();
    expect((await deliver(body)).status).toBe(200);
    expect(await count("payload-jobs")).toBe(0);
  });

  it("survives ten deliveries of one event at the same moment", async () => {
    const body = eventBody(await place());
    const responses = await Promise.all(Array.from({ length: 10 }, () => deliver(body)));
    expect(responses.map(({ status }) => status)).toEqual(Array(10).fill(200));
    expect(await count("stripe-events")).toBe(1);
    expect(await count("payload-jobs")).toBe(1);
  });

  it("pays once when two different events of the order are processed together", async () => {
    const order = await place();
    await deliver(eventBody(order));
    await deliver(eventBody(order, { type: "async_payment_succeeded" }));
    const { docs } = await payload.find({ collection: "stripe-events", overrideAccess: true });
    expect(docs).toHaveLength(2);
    await Promise.all(docs.map(({ id }) => processStripeEvent(payload, id, [])));
    const after = await payload.find({ collection: "stripe-events", overrideAccess: true });
    // Whichever came second saw the order already paid: the lock kept them apart.
    expect(after.docs.map(({ outcome }) => outcome).sort()).toEqual([
      "awaiting_payment -> paid",
      "paid -> paid",
    ]);
  });

  it.each([
    ["async_payment_succeeded", "completed", "paid"],
    ["async_payment_failed", "completed", "payment_failed"],
  ])("%s arriving before %s ends %s", async (first, second, status) => {
    const order = await place();
    for (const type of [first, second]) {
      await deliver(eventBody(order, { type, paymentStatus: "unpaid" }));
      await runJobs();
    }
    expect((await reload(order)).status).toBe(status);
  });
});

describe("a payment arriving while something else writes the order", () => {
  /** Resolves once a connection waits for a lock held by another one. */
  async function someoneWaits(): Promise<void> {
    const { drizzle } = payload.db as unknown as {
      drizzle: { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };
    };
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const { rows } = await drizzle.execute(
        sql`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (rows.length > 0) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("nobody waited for the order's lock");
  }

  /** Marks the order paid as the job does, and commits only once `other` is stuck behind that change. */
  async function payDuring<T>(order: Order, other: () => Promise<T>): Promise<T> {
    let result: Promise<T> | undefined;
    await inTransaction(payload, async (req) => {
      const locked = await lockOrder(req, tenantId.upwilling, order.reference);
      await updateLockedOrder(req, locked, { status: "paid", paidAt: "2027-01-01T00:00:00.000Z" });
      result = other();
      await someoneWaits();
    });
    if (result === undefined) {
      throw new Error("the other operation did not start");
    }
    return result;
  }

  it("opening the payment page again does not undo the payment", async () => {
    const order = await place();
    const stripe = {
      checkout: {
        sessions: { create: () => Promise.resolve({ id: "cs_late", url: "http://x.test/pay" }) },
      },
    } as unknown as Stripe;
    await payDuring(order, () =>
      openPaymentPage(payload, stripe, siteOf("upwilling"), {
        reference: order.reference,
        successUrl: "http://x.test",
        cancelUrl: "http://x.test",
      }),
    );
    const after = await reload(order);
    expect(after).toMatchObject({ status: "paid", paidAt: "2027-01-01T00:00:00.000Z" });
    expect(after.stripeSessionId).toBeNull();
  });

  it("erasing a person's data neither undoes a late payment nor empties the paid order", async () => {
    const customer = { name: "Tardive Exemple", email: "tardive@example.test" };
    const order = await place("upwilling", { customer });
    await deliver(eventBody(order, { type: "expired", paymentStatus: "unpaid" }));
    await runJobs();
    expect((await reload(order)).status).toBe("cancelled");
    const result = await payDuring(order, () =>
      anonymizeOrders(payload, tenantId.upwilling, customer.email),
    );
    expect(result).toEqual({ anonymized: 0, kept: 1 });
    expect(await reload(order)).toMatchObject({ status: "paid", customerEmail: customer.email });
  });
});

describe("refused webhooks", () => {
  it.each<[string, Delivery]>([
    ["a wrong secret", { secret: "whsec_wrong" }],
    ["a body changed after signing", { signedBody: "{}" }],
    ["an old signature (replay)", { timestamp: Math.floor(Date.now() / 1000) - 3600 }],
    ["the other site's secret", { secret: SECRETS.careerboost }],
    ["a test event in production", { deployEnv: "production" }],
  ])("answers 400 to %s and stores nothing", async (_name, options) => {
    const order = await place();
    expect((await deliver(eventBody(order), options)).status).toBe(400);
    expect(await count("stripe-events")).toBe(0);
    expect(await count("payload-jobs")).toBe(0);
  });

  it("accepts a live event in production only", async () => {
    const order = await place();
    const live = () => eventBody(order, { livemode: true });
    expect((await deliver(live())).status).toBe(400);
    expect((await deliver(live(), { deployEnv: "production" })).status).toBe(200);
  });

  it("answers 400 without a signature", async () => {
    const request = new Request("http://hooks.localhost/x", { method: "POST", body: "{}" });
    expect((await receive(request, "upwilling")).status).toBe(400);
  });

  it("does not mark an order paid when the amount differs; the job keeps the error", async () => {
    const order = await place();
    await deliver(eventBody(order, { amount: 100 }));
    await runJobs();
    expect((await reload(order)).status).toBe("awaiting_payment");
    const jobs = await payload.find({ collection: "payload-jobs", overrideAccess: true });
    expect(jobs.docs[0]?.totalTried).toBe(1);
  });

  it("acknowledges and ignores event types it does not handle", async () => {
    const order = await place();
    expect((await deliver(eventBody(order, { type: "other" }))).status).toBe(200);
    expect(await count("stripe-events")).toBe(0);
  });
});

describe("tenant isolation and access", () => {
  it("an event of Career Boost's Stripe account cannot pay an academy order", async () => {
    const order = await place();
    // Names the academy: ignored. Names Career Boost: stored, but the order is not found on that site.
    await deliver(eventBody(order), { site: "careerboost" });
    expect(await count("stripe-events")).toBe(0);
    await deliver(eventBody(order, { tenant: "careerboost" }), { site: "careerboost" });
    await runJobs();
    expect((await reload(order)).status).toBe("awaiting_payment");
  });

  it("managers read their own site's records only; everyone else reads none", async () => {
    await deliver(eventBody(await place()));
    for (const collection of RECORDS) {
      const find = (user: ActingUser | null) =>
        payload.find({ collection, depth: 0, ...asUser(user) });
      expect((await find(users.upwilling)).totalDocs, collection).toBeGreaterThan(0);
      const foreign = await find(users.careerboost);
      expect(foreign.docs.every(({ tenant }) => tenant === tenantId.careerboost)).toBe(true);
      for (const user of [users.public, users.trainer, null]) {
        await expect(find(user), collection).rejects.toThrow();
      }
    }
  });

  it("nobody writes an order through the API, not even a super admin", async () => {
    const order = await place();
    const { id, ...copy } = order;
    for (const user of [users.admin, users.upwilling, users.careerboost, users.public, null]) {
      const collection = "orders";
      const acting = { collection, ...asUser(user) } as const;
      await expect(payload.update({ ...acting, id, data: { status: "paid" } })).rejects.toThrow();
      await expect(payload.delete({ ...acting, id })).rejects.toThrow();
      await expect(
        payload.create({ ...acting, data: { ...copy, reference: "copy-12345" } }),
      ).rejects.toThrow();
    }
    expect((await reload(order)).status).toBe("awaiting_payment");
  });
});

describe("legal settings (ADR-011 update, D4 and D5)", () => {
  const values = {
    vatRegime: "not_applicable",
    vatMention: "Mention d’essai",
    paymentTermsDays: 45,
    withdrawalDays: 14,
    firstPaymentMaxPercent: 30,
  } as const;
  const collection = "commerce-settings" as const;

  it("gives provisional, unconfirmed defaults: production sells nothing, other environments do", async () => {
    for (const site of SITES) {
      expect(await findLegalSettings(payload, siteOf(site))).toEqual(DEFAULT_LEGAL_SETTINGS[site]);
      await expect(assertSiteMaySell(payload, siteOf(site), "production")).rejects.toThrow(
        "pas encore ouvert",
      );
      await assertSiteMaySell(payload, siteOf(site), "recette");
    }
  });

  it("opens production for the confirmed site only, by a super admin only", async () => {
    const data = { ...values, tenant: tenantId.careerboost };
    for (const user of [users.careerboost, users.public, null]) {
      await expect(payload.create({ collection, data, ...asUser(user) })).rejects.toThrow();
    }
    const { id } = await payload.create({ collection, data, ...asUser(users.admin) });
    await expect(assertSiteMaySell(payload, siteOf("careerboost"), "production")).rejects.toThrow();

    const confirm = (user: ActingUser, confirmedBy?: string) =>
      payload.update({
        collection,
        id,
        data: { confirmed: true, ...(confirmedBy === undefined ? {} : { confirmedBy }) },
        ...asUser(user),
      });
    await expect(confirm(users.careerboost, "moi")).rejects.toThrow();
    // Who validated is part of the confirmation.
    await expect(confirm(users.admin)).rejects.toThrow();
    await confirm(users.admin, "Comptable Exemple, 28/12/2026");
    await assertSiteMaySell(payload, siteOf("careerboost"), "production");
    expect(await findLegalSettings(payload, siteOf("careerboost"))).toMatchObject({
      confirmed: true,
      paymentTermsDays: 45,
    });
    await expect(assertSiteMaySell(payload, siteOf("upwilling"), "production")).rejects.toThrow();
  });

  it("is readable by the site's managers only", async () => {
    const find = (user: ActingUser | null) => payload.find({ collection, ...asUser(user) });
    expect((await find(users.careerboost)).totalDocs).toBe(1);
    expect((await find(users.upwilling)).totalDocs).toBe(0);
    await expect(find(users.public)).rejects.toThrow();
    await expect(find(null)).rejects.toThrow();
  });
});

describe("a person's data", () => {
  it("exports their orders of one site; erases the unpaid ones and keeps the paid ones", async () => {
    const customer = { name: "Personne Exemple", email: "Personne@example.test" };
    const paid = await place("upwilling", { customer });
    const abandoned = await place("upwilling", { customer });
    const elsewhere = await place("careerboost", { customer });
    await deliver(eventBody(paid));
    await deliver(eventBody(abandoned, { type: "expired", paymentStatus: "unpaid" }));
    await runJobs();
    const exported = await exportOrders(payload, tenantId.upwilling, customer.email);
    expect(exported.map(({ id }) => id).sort()).toEqual([paid.id, abandoned.id].sort());
    expect(await anonymizeOrders(payload, tenantId.upwilling, customer.email)).toEqual({
      anonymized: 1,
      kept: 1,
    });
    expect((await reload(abandoned)).customerEmail).toBeNull();
    expect((await reload(paid)).customerName).toBe(customer.name);
    expect((await reload(elsewhere)).customerName).toBe(customer.name);
  });
});

describe("with the Stripe simulator", () => {
  let app: Server;
  let simulator: StripeSimulator;
  const received: { host: string | undefined; status: number }[] = [];
  let refuseNext = 0;

  beforeAll(async () => {
    // Stands for the cms container: hands the request to the same handler as the route.
    app = createServer((request, response) => {
      void (async () => {
        const chunks: Buffer[] = [];
        for await (const chunk of request as AsyncIterable<Buffer>) {
          chunks.push(chunk);
        }
        let status = 500;
        if (refuseNext > 0) {
          refuseNext -= 1;
        } else {
          const site = SITES.find((slug) => request.url === `/api/webhooks/stripe/${slug}`);
          const answer = await receive(
            new Request("http://hooks.localhost/x", {
              method: "POST",
              body: Buffer.concat(chunks).toString("utf8"),
              headers: { "stripe-signature": String(request.headers["stripe-signature"]) },
            }),
            site ?? "upwilling",
          );
          status = answer.status;
        }
        received.push({ host: request.headers.host, status });
        response.writeHead(status).end();
      })();
    });
    await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
    const { port } = app.address() as AddressInfo;
    simulator = await startStripeSimulator({
      accounts: SITES.map((site) => ({
        site,
        secretKey: `sk_test_sim_${site}`,
        webhookSecret: SECRETS[site],
      })),
      port: 0,
      webhook: { origin: `http://127.0.0.1:${String(port)}`, host: "hooks.localhost:3000" },
      delayMs: 0,
      retryMs: 0,
    });
  });
  beforeEach(() => {
    received.length = 0;
    refuseNext = 0;
  });
  afterAll(async () => {
    await simulator.close();
    await new Promise((resolve) => app.close(resolve));
  });

  const stripe = (site: Site) =>
    stripeFor(site, {
      STRIPE_API_URL: simulator.origin,
      STRIPE_SECRET_KEY__UPWILLING: "sk_test_sim_upwilling",
      STRIPE_SECRET_KEY__CAREERBOOST: "sk_test_sim_careerboost",
    });
  const open = (order: Order, site: Site = "upwilling", successUrl = "http://x.localhost/merci") =>
    openPaymentPage(payload, stripe(site), siteOf(site), {
      reference: order.reference,
      successUrl,
      cancelUrl: "http://x.localhost/annule",
    });
  async function choose(url: string, action: string) {
    const response = await fetch(url, {
      method: "POST",
      body: new URLSearchParams({ action }),
      redirect: "manual",
    });
    await simulator.settled();
    return response;
  }

  it.each([
    ["pay", "paid", 1, "merci"],
    ["pay-twice", "paid", 2, "merci"],
    ["delayed-ok", "paid", 2, "merci"],
    ["delayed-ko", "payment_failed", 2, "merci"],
    ["abandon", "cancelled", 1, "annule"],
  ])("%s: the order ends %s after %i webhook(s)", async (action, status, webhooks, page) => {
    for (const site of SITES) {
      received.length = 0;
      const order = await place(site);
      const response = await choose(await open(order, site), action);
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(`http://x.localhost/${page}`);
      expect(received).toEqual(Array(webhooks).fill({ host: "hooks.localhost:3000", status: 200 }));
      await runJobs();
      await runJobs();
      expect((await reload(order)).status).toBe(status);
    }
  });

  it("a refused card stays on the page, tells the site nothing, and can be tried again", async () => {
    const order = await place();
    const url = await open(order);
    const refused = await choose(url, "decline");
    expect(refused.status).toBe(200);
    expect(await refused.text()).toContain("Votre carte a été refusée");
    expect(received).toEqual([]);
    await choose(url, "pay");
    await runJobs();
    expect((await reload(order)).status).toBe("paid");
  });

  it("opens one page per order, whose content is escaped, and none once it is paid", async () => {
    const order = await place("upwilling", {
      items: [{ label: "<b>Article</b>", quantity: 2, unitPriceCents: 1_250 }],
    });
    const urls = await Promise.all([open(order), open(order)]);
    expect(urls[0]).toBe(urls[1]);
    const page = await (await fetch(urls[0])).text();
    expect(page).not.toContain("<b>");
    expect(page).toMatch(/25,00/);
    const session = await stripe("upwilling").checkout.sessions.retrieve(
      (await reload(order)).stripeSessionId ?? "",
    );
    expect(session).toMatchObject({ amount_total: 2_500, client_reference_id: order.reference });
    await choose(urls[0], "pay");
    await runJobs();
    await expect(open(order)).rejects.toThrow("ne peut pas être payée");
    // A page already used changes nothing.
    received.length = 0;
    expect((await choose(urls[0], "abandon")).status).toBe(200);
    expect(received).toEqual([]);
  });

  it("sends a refused webhook again", async () => {
    const order = await place();
    const url = await open(order);
    refuseNext = 1;
    await choose(url, "pay");
    expect(received.map(({ status }) => status)).toEqual([500, 200]);
    await runJobs();
    expect((await reload(order)).status).toBe("paid");
  });

  it("does not open the other site's order, and says « indisponible » when Stripe refuses or is down", async () => {
    const order = await place();
    await expect(open(order, "careerboost")).rejects.toThrow("introuvable");
    const args = { reference: order.reference, successUrl: "http://x.test", cancelUrl: "x" };
    // A parameter Stripe refuses (cancelUrl is not an address), an unknown key, a server that does not answer.
    const clients = [
      stripe("upwilling"),
      new Stripe("sk_test_unknown", {
        host: "127.0.0.1",
        port: new URL(simulator.origin).port,
        protocol: "http",
      }),
      new Stripe("sk_test_x", {
        host: "127.0.0.1",
        port: 1,
        protocol: "http",
        maxNetworkRetries: 0,
      }),
    ];
    for (const client of clients) {
      await expect(openPaymentPage(payload, client, siteOf("upwilling"), args)).rejects.toThrow(
        "momentanément indisponible",
      );
    }
    expect((await reload(order)).status).toBe("awaiting_payment");
  });

  it("refuses a parameter it does not simulate and a reused idempotency key", async () => {
    const base: Stripe.Checkout.SessionCreateParams = {
      mode: "payment",
      success_url: "http://x.test",
      cancel_url: "http://x.test",
      line_items: [
        {
          quantity: 1,
          price_data: { currency: "eur", unit_amount: 5, product_data: { name: "A" } },
        },
      ],
    };
    const { sessions } = stripe("upwilling").checkout;
    await expect(sessions.create({ ...base, allow_promotion_codes: true })).rejects.toThrow(
      "allow_promotion_codes",
    );
    const options = { idempotencyKey: "same-key" };
    await sessions.create(base, options);
    await expect(
      sessions.create({ ...base, client_reference_id: "other" }, options),
    ).rejects.toThrow("same parameters");
  });
});

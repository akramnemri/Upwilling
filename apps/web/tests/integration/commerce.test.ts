import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, seed } from "../../scripts/seed-data";
import { withErrorHandling } from "../../src/lib/http/route-handler";
import { processStripeEvent } from "../../src/modules/commerce/jobs/process-stripe-event";
import { handleStripeWebhook } from "../../src/modules/commerce/server/stripe-webhook";
import { createCheckoutSession } from "../../src/modules/commerce/services/checkout";
import { issueInvoice } from "../../src/modules/commerce/services/invoices";
import {
  confirmPurchaseOrder,
  placeOrder,
  recordBankTransfer,
  type NewOrder,
} from "../../src/modules/commerce/services/orders";
import { stripeClient } from "../../src/modules/commerce/services/stripe-client";
import { inTransaction, transactionSql } from "../../src/modules/commerce/services/transaction";
import config from "../../src/payload.config";
import type { Order, User } from "../../src/payload-types";

// Essai 6 (Task 4.2): real PostgreSQL, real `stripe` package, events signed locally. Nothing here reaches Stripe.
type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };
const COLLECTIONS = ["orders", "invoices", "stripe-events", "spike-enrollments"] as const;
const SECRETS: Record<Site, string> = { upwilling: "whsec_a", careerboost: "whsec_b" };

const stripe = stripeClient("sk_test_x");
let payload: Payload;
const tenantId = {} as Record<Site, number>;
const users = {} as Record<Site | "admin" | "public", ActingUser>;
let counter = 0;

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

const input = (overrides: Partial<NewOrder> = {}): NewOrder => ({
  reference: `order-test-${++counter}`,
  method: "card",
  session: { ref: "session-1", label: "Formation Exemple", unitPriceCents: 45_050 },
  customer: {
    name: "Entreprise Exemple",
    email: "achats@example.test",
    address: "1 rue de l'Exemple",
    siren: "000000003",
  },
  participants: [
    { name: "Une", email: "une@example.test" },
    { name: "Deux", email: "Deux@example.test" },
  ],
  ...overrides,
});
const place = (overrides: Partial<NewOrder> = {}, site: Site = "upwilling") =>
  placeOrder(payload, tenantId[site], input(overrides));

const reload = (order: Order) =>
  payload.findByID({ collection: "orders", id: order.id, depth: 0, overrideAccess: true });
async function enrolled(order: Order): Promise<string[]> {
  const { docs } = await payload.find({
    collection: "spike-enrollments",
    where: { order: { equals: order.id } },
    depth: 0,
    overrideAccess: true,
  });
  return docs.map(({ participantEmail }) => participantEmail).sort();
}

type EventOptions = {
  id?: string;
  type?: string;
  paymentStatus?: string;
  amount?: number;
  tenant?: Site;
};
function eventBody(order: Order, options: EventOptions = {}): string {
  return JSON.stringify({
    id: options.id ?? `evt_test_${++counter}`,
    object: "event",
    type: options.type ?? "checkout.session.completed",
    data: {
      object: {
        id: `cs_test_${order.id}`,
        object: "checkout.session",
        payment_status: options.paymentStatus ?? "paid",
        amount_total: options.amount ?? order.totalCents,
        currency: "eur",
        metadata: { orderReference: order.reference, tenant: options.tenant ?? "upwilling" },
      },
    },
  });
}
/** Delivers a body as Stripe would. `signedBody` and `secret` let a test sign something else. */
function deliver(
  body: string,
  options: { site?: Site; secret?: string; signedBody?: string; timestamp?: number } = {},
): Promise<Response> {
  const site = options.site ?? "upwilling";
  const signature = stripe.webhooks.generateTestHeaderString({
    payload: options.signedBody ?? body,
    secret: options.secret ?? SECRETS[site],
    ...(options.timestamp === undefined ? {} : { timestamp: options.timestamp }),
  });
  return withErrorHandling("test", (request) =>
    handleStripeWebhook(request, {
      payload,
      tenant: site,
      tenantId: tenantId[site],
      stripe,
      webhookSecret: SECRETS[site],
    }),
  )(
    new Request("http://admin.localhost/api/webhooks/stripe/x", {
      method: "POST",
      body,
      headers: { "stripe-signature": signature },
    }),
  );
}
const runJobs = () => payload.jobs.run({ limit: 100 });
const count = async (collection: "stripe-events" | "payload-jobs") =>
  (await payload.count({ collection, overrideAccess: true })).totalDocs;

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const tenants = await payload.find({ collection: "tenants", depth: 0, overrideAccess: true });
  for (const tenant of tenants.docs) {
    tenantId[tenant.slug] = tenant.id;
  }
  users.admin = await actingUser(SEED_ADMIN.email);
  users.public = await actingUser(SEED_PUBLIC.email);
  users.upwilling = await actingUser(SEED_STAFF.upwilling.email);
  // The seed's Career Boost volunteer is an editor; a manager is the harder case for isolation.
  await payload.update({
    collection: "users",
    where: { email: { equals: SEED_STAFF.careerboost.email } },
    data: { tenants: [{ tenant: tenantId.careerboost, role: "manager" }] },
    overrideAccess: true,
  });
  users.careerboost = await actingUser(SEED_STAFF.careerboost.email);
});

beforeEach(async () => {
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  await payload.delete({ collection: "stripe-events", where: {}, overrideAccess: true });
});

afterAll(async () => {
  await payload.destroy();
});

describe("webhook to enrollment", () => {
  it("stores the event, answers, then the job marks the order paid and enrolls everyone", async () => {
    const order = await place();
    expect(order.totalCents).toBe(90_100);
    expect((await deliver(eventBody(order))).status).toBe(200);
    // Nothing is applied during the request itself.
    expect((await reload(order)).status).toBe("awaiting_payment");
    await runJobs();
    expect((await reload(order)).status).toBe("paid");
    expect(await enrolled(order)).toEqual(["deux@example.test", "une@example.test"]);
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
    expect(await enrolled(order)).toHaveLength(2);
  });

  it("survives ten deliveries of one event at the same moment", async () => {
    const order = await place();
    const body = eventBody(order);
    const responses = await Promise.all(Array.from({ length: 10 }, () => deliver(body)));
    expect(responses.map(({ status }) => status)).toEqual(Array(10).fill(200));
    expect(await count("stripe-events")).toBe(1);
    expect(await count("payload-jobs")).toBe(1);
  });

  it("enrolls once when the event is processed five times at the same moment", async () => {
    const order = await place();
    await deliver(eventBody(order));
    const { docs } = await payload.find({ collection: "stripe-events", overrideAccess: true });
    const id = docs[0]?.id ?? 0;
    await Promise.all(Array.from({ length: 5 }, () => processStripeEvent(payload, id)));
    expect((await reload(order)).status).toBe("paid");
    expect(await enrolled(order)).toHaveLength(2);
  });

  it("enrolls once when two different events of the order are processed together", async () => {
    const order = await place();
    await deliver(eventBody(order));
    await deliver(eventBody(order, { type: "checkout.session.async_payment_succeeded" }));
    const { docs } = await payload.find({ collection: "stripe-events", overrideAccess: true });
    expect(docs).toHaveLength(2);
    await Promise.all(docs.map(({ id }) => processStripeEvent(payload, id)));
    expect(await enrolled(order)).toHaveLength(2);
  });
});

describe("events out of order, failed and cancelled payments", () => {
  const unpaid = { paymentStatus: "unpaid" };
  it.each([
    ["async_payment_succeeded", "completed", "paid", 2],
    ["async_payment_failed", "completed", "payment_failed", 0],
  ])("%s before %s ends %s", async (first, second, status, places) => {
    const order = await place();
    for (const type of [first, second]) {
      await deliver(eventBody(order, { type: `checkout.session.${type}`, ...unpaid }));
      await runJobs();
    }
    expect((await reload(order)).status).toBe(status);
    expect(await enrolled(order)).toHaveLength(places);
  });

  it("cancels an abandoned order without enrolling anyone", async () => {
    const order = await place();
    await deliver(eventBody(order, { type: "checkout.session.expired", ...unpaid }));
    await runJobs();
    expect((await reload(order)).status).toBe("cancelled");
    expect(await enrolled(order)).toEqual([]);
  });
});

describe("refused webhooks", () => {
  it.each([
    ["a wrong secret", { secret: "whsec_wrong" }],
    ["a body changed after signing", { signedBody: "{}" }],
    ["an old signature (replay)", { timestamp: Math.floor(Date.now() / 1000) - 3600 }],
    ["the other site's secret", { secret: SECRETS.careerboost }],
  ])("answers 400 to %s and stores nothing", async (_name, options) => {
    const order = await place();
    expect((await deliver(eventBody(order), options)).status).toBe(400);
    expect(await count("stripe-events")).toBe(0);
    expect(await count("payload-jobs")).toBe(0);
  });

  it("does not mark an order paid when the amount differs; the job shows the error", async () => {
    const order = await place();
    await deliver(eventBody(order, { amount: 100 }));
    await runJobs();
    expect((await reload(order)).status).toBe("awaiting_payment");
    const jobs = await payload.find({ collection: "payload-jobs", overrideAccess: true });
    expect(jobs.docs).toHaveLength(1);
    expect(jobs.docs[0]?.totalTried).toBe(1);
  });

  it("acknowledges and ignores event types it does not handle", async () => {
    const order = await place();
    expect((await deliver(eventBody(order, { type: "charge.updated" }))).status).toBe(200);
    expect(await count("stripe-events")).toBe(0);
  });
});

describe("tenant isolation", () => {
  it("an event of Career Boost's Stripe account cannot pay an academy order", async () => {
    const order = await place();
    // Names the academy: ignored. Names Career Boost: stored, but the order is not found on that site.
    await deliver(eventBody(order), { site: "careerboost" });
    expect(await count("stripe-events")).toBe(0);
    await deliver(eventBody(order, { tenant: "careerboost" }), { site: "careerboost" });
    await runJobs();
    expect((await reload(order)).status).toBe("awaiting_payment");
    expect(await enrolled(order)).toEqual([]);
  });

  it("managers read their own site's records only; accounts and visitors read none", async () => {
    const order = await place({ method: "bank_transfer" });
    await issueInvoice(payload, {
      tenant: "upwilling",
      tenantId: tenantId.upwilling,
      reference: order.reference,
    });
    const paid = await place();
    await deliver(eventBody(paid));
    await runJobs();
    for (const collection of COLLECTIONS) {
      const own = await payload.find({
        collection,
        user: users.upwilling,
        overrideAccess: false,
        depth: 0,
      });
      expect(own.totalDocs, collection).toBeGreaterThan(0);
      const foreign = await payload.find({
        collection,
        user: users.careerboost,
        overrideAccess: false,
        depth: 0,
      });
      expect(foreign.totalDocs, collection).toBe(0);
      for (const user of [users.public, null]) {
        await expect(
          payload.find({ collection, user, overrideAccess: false }),
          collection,
        ).rejects.toThrow();
      }
    }
  });

  it("nobody creates, edits or deletes commerce records through the API, not even a super admin", async () => {
    const order = await place();
    for (const user of [users.admin, users.upwilling, users.careerboost]) {
      const acting = { user, overrideAccess: false } as const;
      await expect(
        payload.update({ collection: "orders", id: order.id, data: { status: "paid" }, ...acting }),
      ).rejects.toThrow();
      await expect(
        payload.delete({ collection: "orders", id: order.id, ...acting }),
      ).rejects.toThrow();
      const { id: _id, ...copy } = order;
      await expect(
        payload.create({
          collection: "orders",
          data: { ...copy, reference: "copy-1234" },
          ...acting,
        }),
      ).rejects.toThrow();
    }
    expect((await reload(order)).status).toBe("awaiting_payment");
  });

  it("a manager of the other site cannot record a transfer or accept a purchase order", async () => {
    const order = await place({ method: "bank_transfer" });
    const args = { tenantId: tenantId.upwilling, reference: order.reference };
    for (const user of [users.careerboost, users.public]) {
      await expect(confirmPurchaseOrder(payload, { ...args, user })).rejects.toThrow("refusé");
      await expect(
        recordBankTransfer(payload, {
          ...args,
          user,
          amountCents: order.totalCents,
          transferReference: "VIR-1",
        }),
      ).rejects.toThrow("refusé");
    }
    // Naming their own site instead does not reach the academy's order.
    await expect(
      confirmPurchaseOrder(payload, {
        tenantId: tenantId.careerboost,
        reference: order.reference,
        user: users.careerboost,
      }),
    ).rejects.toThrow("introuvable");
  });
});

describe("bank transfer and purchase order", () => {
  const invoiceOf = (order: Order) =>
    issueInvoice(payload, {
      tenant: "upwilling",
      tenantId: tenantId.upwilling,
      reference: order.reference,
    });

  it("transfer: invoice first, places once the exact amount has arrived, once only", async () => {
    const order = await place({ method: "bank_transfer" });
    const invoice = await invoiceOf(order);
    expect(invoice.totalCents).toBe(90_100);
    expect(await enrolled(order)).toEqual([]);
    const transfer = {
      tenantId: tenantId.upwilling,
      reference: order.reference,
      transferReference: "VIR-2027-1",
      user: users.upwilling,
    };
    await expect(recordBankTransfer(payload, { ...transfer, amountCents: 90_000 })).rejects.toThrow(
      "montant",
    );
    await Promise.all([
      recordBankTransfer(payload, { ...transfer, amountCents: 90_100 }),
      recordBankTransfer(payload, { ...transfer, amountCents: 90_100 }),
    ]);
    expect((await reload(order)).status).toBe("paid");
    expect(await enrolled(order)).toHaveLength(2);
    // The invoice already issued stays as it was.
    expect((await invoiceOf(order)).id).toBe(invoice.id);
  });

  it("purchase order: accepted, everyone enrolled, invoice due after the agreed terms", async () => {
    const order = await place({
      method: "purchase_order",
      purchaseOrderNumber: "BC-42",
      paymentTermsDays: 45,
    });
    await expect(invoiceOf(order)).rejects.toThrow("pas encore");
    await confirmPurchaseOrder(payload, {
      tenantId: tenantId.upwilling,
      reference: order.reference,
      user: users.upwilling,
    });
    expect(await enrolled(order)).toHaveLength(2);
    const invoice = await invoiceOf(order);
    const days = (Date.parse(invoice.dueOn) - Date.parse(invoice.issuedOn)) / 86_400_000;
    expect(days).toBe(45);
    expect(invoice.document).toMatchObject({ purchaseOrderNumber: "BC-42", line: { quantity: 2 } });
  });

  it.each([
    ["no purchase order number", { method: "purchase_order", paymentTermsDays: 30 }],
    [
      "terms over 60 days",
      { method: "purchase_order", purchaseOrderNumber: "BC-1", paymentTermsDays: 90 },
    ],
    ["no participant", { participants: [] }],
    [
      "the same participant twice",
      {
        participants: [
          { name: "A", email: "a@example.test" },
          { name: "B", email: "A@example.test" },
        ],
      },
    ],
    ["a price in fractions of a cent", { session: { ref: "s", label: "S", unitPriceCents: 1.5 } }],
  ] satisfies [string, Partial<NewOrder>][])("refuses an order with %s", async (_name, order) => {
    await expect(place(order)).rejects.toThrow("Commande invalide");
  });

  it("creates one order for the same form sent several times at once", async () => {
    const order = input();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => placeOrder(payload, tenantId.upwilling, order)),
    );
    expect(new Set(results.map(({ id }) => id)).size).toBe(1);
  });
});

describe("invoice numbers", () => {
  async function numbers(site: Site): Promise<number[]> {
    const { docs } = await payload.find({
      collection: "invoices",
      where: { tenant: { equals: tenantId[site] } },
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });
    return docs.map(({ number }) => Number(number.slice(2))).sort((a, b) => a - b);
  }
  const unbroken = (length: number) => Array.from({ length }, (_, index) => index + 1);

  it("stay without gap or duplicate when issued together, one sequence per legal entity", async () => {
    const before = { up: await numbers("upwilling"), cb: await numbers("careerboost") };
    const orders = await Promise.all(
      Array.from({ length: 24 }, async (_, index) => {
        const tenant: Site = index % 3 === 0 ? "careerboost" : "upwilling";
        return { tenant, order: await place({ method: "bank_transfer" }, tenant) };
      }),
    );
    // Every invoice is asked for twice, all at the same time.
    await Promise.all(
      [...orders, ...orders].map(({ tenant, order }) =>
        issueInvoice(payload, { tenant, tenantId: tenantId[tenant], reference: order.reference }),
      ),
    );
    expect(await numbers("upwilling")).toEqual(unbroken(before.up.length + 16));
    expect(await numbers("careerboost")).toEqual(unbroken(before.cb.length + 8));
  });

  it("release a number when issuing fails after taking it", async () => {
    const before = await numbers("upwilling");
    await expect(
      inTransaction(payload, async (req) => {
        await transactionSql(
          req,
          sql`UPDATE "invoice_counters" SET "last_number" = "last_number" + 1 WHERE "tenant_id" = ${tenantId.upwilling}`,
        );
        throw new Error("printer on fire");
      }),
    ).rejects.toThrow("printer on fire");
    const order = await place({ method: "bank_transfer" });
    await issueInvoice(payload, {
      tenant: "upwilling",
      tenantId: tenantId.upwilling,
      reference: order.reference,
    });
    expect(await numbers("upwilling")).toEqual(unbroken(before.length + 1));
  });
});

describe("checkout session", () => {
  // Answers like Stripe's API on 127.0.0.1, so the real `stripe` package sends its real request.
  let server: Server;
  const requests: { headers: IncomingHttpHeaders; body: URLSearchParams }[] = [];
  let answer: { status: number; body: unknown };
  const local = () =>
    stripeClient("sk_test_x", {
      host: "127.0.0.1",
      port: (server.address() as AddressInfo).port,
      protocol: "http",
      maxNetworkRetries: 0,
    });
  const open = (order: Order) =>
    createCheckoutSession(payload, local(), {
      tenant: "upwilling",
      tenantId: tenantId.upwilling,
      reference: order.reference,
      siteOrigin: "http://upwilling.localhost:3000",
    });

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        requests.push({ headers: request.headers, body: new URLSearchParams(body) });
        response.writeHead(answer.status, { "content-type": "application/json" });
        response.end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterAll(() => {
    server.close();
  });
  beforeEach(() => {
    requests.length = 0;
    answer = {
      status: 200,
      body: { id: "cs_test_local", object: "checkout.session", url: "https://checkout.test/pay" },
    };
  });

  it("asks Stripe for the server's price and quantity, with one key per order", async () => {
    const order = await place();
    answer.body = { ...(answer.body as object), id: `cs_test_open_${order.id}` };
    expect(await open(order)).toBe("https://checkout.test/pay");
    expect(await open(order)).toBe("https://checkout.test/pay");
    const [first, second] = requests;
    expect(Object.fromEntries(first?.body ?? [])).toMatchObject({
      mode: "payment",
      "line_items[0][quantity]": "2",
      "line_items[0][price_data][unit_amount]": "45050",
      "line_items[0][price_data][currency]": "eur",
      "metadata[orderReference]": order.reference,
      "metadata[tenant]": "upwilling",
    });
    expect(first?.headers["idempotency-key"]).toBe(`checkout:upwilling:${order.reference}`);
    expect(second?.headers["idempotency-key"]).toBe(first?.headers["idempotency-key"]);
    expect((await reload(order)).stripeSessionId).toBe(`cs_test_open_${order.id}`);
  });

  it("shows a French message when Stripe fails, and the order can be tried again", async () => {
    const order = await place();
    answer = { status: 500, body: { error: { type: "api_error", message: "down" } } };
    await expect(open(order)).rejects.toThrow("Le paiement en ligne est indisponible.");
    expect((await reload(order)).status).toBe("awaiting_payment");
  });

  it("opens no payment page for a transfer order or an order already paid", async () => {
    await expect(open(await place({ method: "bank_transfer" }))).rejects.toThrow("en ligne");
    const paid = await place();
    await deliver(eventBody(paid));
    await runJobs();
    await expect(open(paid)).rejects.toThrow("en ligne");
    expect(requests).toHaveLength(0);
  });
});

import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, seed } from "../../scripts/seed-data";
import { createJobRunner, WORKER_QUEUES } from "../../src/jobs/run-jobs";
import { getLogger } from "../../src/lib/logger";
import { PAYMENTS_QUEUE } from "../../src/modules/commerce/jobs/queue";
import { PROCESS_STRIPE_EVENT_TASK } from "../../src/modules/commerce/jobs/process-stripe-event";
import { placeOrder } from "../../src/modules/commerce/services/orders";
import { queueRevalidation } from "../../src/modules/core/revalidation/task";
import config from "../../src/payload.config";
import type { Order } from "../../src/payload-types";

// The worker's real passes on the real queue (ADR-007, update 2026-12-28); only the call to the web container is
// replaced, so that every page refresh fails.
const send = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: send }));

let payload: Payload;
let tenantId: number;
let runPass: () => Promise<boolean>;
let counter = 0;

const waiting = (taskSlug: "revalidate" | typeof PROCESS_STRIPE_EVENT_TASK) =>
  payload.find({
    collection: "payload-jobs",
    where: { taskSlug: { equals: taskSlug } },
    pagination: false,
    overrideAccess: true,
  });
const reload = (order: Order) =>
  payload.findByID({ collection: "orders", id: order.id, depth: 0, overrideAccess: true });

async function queueRefreshes(howMany: number): Promise<void> {
  for (let i = 0; i < howMany; i += 1) {
    await queueRevalidation(payload, ["upwilling:pages:*"]);
  }
}

/** An order and its "paid" event, stored with its job in the given queue. */
async function paidOrder(queue: string | undefined, amount = 1_000): Promise<Order> {
  const reference = `queue-test-${String(++counter)}`;
  const order = await placeOrder(
    payload,
    { tenant: "upwilling", tenantId },
    {
      reference,
      customer: { name: "Cliente Exemple", email: "cliente@example.test" },
      items: [{ label: "Article d’essai", quantity: 1, unitPriceCents: 1_000 }],
    },
  );
  const event = await payload.create({
    collection: "stripe-events",
    data: {
      tenant: tenantId,
      eventId: `evt_queue_${String(counter)}`,
      type: "checkout.session.completed",
      sessionId: `cs_test_${String(counter)}`,
      orderReference: reference,
      paymentStatus: "paid",
      amountCents: amount,
      currency: "eur",
    },
    overrideAccess: true,
  });
  await payload.jobs.queue({
    task: PROCESS_STRIPE_EVENT_TASK,
    input: { eventRecordId: event.id },
    ...(queue === undefined ? {} : { queue }),
  });
  return order;
}

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const { docs } = await payload.find({
    collection: "tenants",
    where: { slug: { equals: "upwilling" } },
    overrideAccess: true,
  });
  if (docs[0] === undefined) {
    throw new Error("tenant upwilling is missing");
  }
  tenantId = docs[0].id;
  runPass = createJobRunner({
    loadPayload: () => Promise.resolve(payload),
    logger: getLogger(),
    queues: WORKER_QUEUES,
  });
});

beforeEach(async () => {
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  send.mockReset().mockRejectedValue(new Error("revalidation refused (synthetic)"));
});

afterAll(async () => {
  await payload.destroy();
});

describe("the worker's queues", () => {
  it("applies a payment in the first pass while many page refreshes are failing", async () => {
    await queueRefreshes(12);
    const order = await paidOrder(PAYMENTS_QUEUE);
    // The payment is already applied when the first refresh is tried.
    const seen: string[] = [];
    send.mockImplementation(async () => {
      seen.push((await reload(order)).status);
      throw new Error("revalidation refused (synthetic)");
    });
    await runPass();
    expect((await reload(order)).status).toBe("paid");
    expect(seen).toEqual(["paid", "paid", "paid", "paid", "paid"]);
  });

  it("goes on at once after a full pass, and stops when only delayed retries remain", async () => {
    await queueRefreshes(12);
    expect(await runPass()).toBe(true);
    expect(await runPass()).toBe(true);
    // The two last ones: the ten others wait for their retry.
    expect(await runPass()).toBe(false);
    expect(await runPass()).toBe(false);
    expect(send).toHaveBeenCalledTimes(12);
    const { docs } = await waiting("revalidate");
    expect(docs.map(({ totalTried }) => totalTried)).toEqual(Array(12).fill(1));
  });

  it("still runs a payment stored in the default queue before the update", async () => {
    const order = await paidOrder(undefined);
    expect((await waiting(PROCESS_STRIPE_EVENT_TASK)).docs[0]?.queue).toBe("default");
    await runPass();
    expect((await reload(order)).status).toBe("paid");
  });

  it("shows the failed jobs of both queues to a super admin", async () => {
    await queueRefreshes(1);
    await paidOrder(PAYMENTS_QUEUE, 1);
    await runPass();
    const admin = (
      await payload.find({
        collection: "users",
        where: { email: { equals: SEED_ADMIN.email } },
        depth: 0,
        overrideAccess: true,
      })
    ).docs[0];
    if (admin === undefined) {
      throw new Error("the seed's super admin is missing");
    }
    const { docs } = await payload.find({
      collection: "payload-jobs",
      where: { totalTried: { greater_than: 0 } },
      overrideAccess: false,
      user: { ...admin, collection: "users" },
    });
    expect(docs.map(({ queue }) => queue).sort()).toEqual(["default", PAYMENTS_QUEUE]);
  });
});

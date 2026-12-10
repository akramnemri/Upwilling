import { getPayload, type Payload } from "payload";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { deleteOldJobs } from "../../src/modules/core/collections/payload-jobs";
import { queueEmail } from "../../src/modules/notifications";
import config from "../../src/payload.config";

// Email jobs (ADR-007, ADR-012, Task 3.4a): a request queues, the worker's pass (`payload.jobs.run`, as
// src/jobs/run-jobs.ts calls it) sends. No mail server in CI: `sendEmail` is replaced by a spy, so these tests
// cover the queue, the rendering, the per-site sender and the retry policy, not SMTP itself (checked by hand
// against Mailpit, see the runbook).
let payload: Payload;

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  // The seed's pages and settings queue cache revalidations (Task 3.5b): start from an empty queue.
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
}, 120_000);

afterEach(async () => {
  vi.restoreAllMocks();
  // Every test starts with an empty queue (system cleanup, no user).
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
});

afterAll(async () => {
  await payload.destroy();
});

const queuedJobs = () =>
  payload.find({ collection: "payload-jobs", depth: 0, overrideAccess: true, limit: 10 });

describe("email jobs", () => {
  it("queues without sending, then the worker's pass sends under the site's name", async () => {
    const send = vi.spyOn(payload, "sendEmail").mockResolvedValue(undefined);
    await queueEmail(payload, { to: "test@example.test", template: "test", site: "careerboost" });

    // Queued only: nothing sent during the "request".
    expect(send).not.toHaveBeenCalled();
    expect((await queuedJobs()).totalDocs).toBe(1);

    await payload.jobs.run({ limit: 5 });
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(message).toMatchObject({
      to: "test@example.test",
      subject: "Message de test — Career Boost",
      from: { name: "Career Boost" },
    });
    expect(message.html).toContain('<html lang="fr">');
    // Done jobs are removed (Payload's default), so the queue only holds what still has to be sent.
    expect((await queuedJobs()).totalDocs).toBe(0);
  });

  it("keeps a failed email in the queue with its error, to be retried later", async () => {
    const send = vi
      .spyOn(payload, "sendEmail")
      .mockRejectedValue(new Error("SMTP unavailable (synthetic)"));
    await queueEmail(payload, {
      to: "test@example.test",
      template: "verifyEmail",
      site: "upwilling",
      url: "http://upwilling.localhost:3000/compte/verification?token=synthetic",
    });

    await payload.jobs.run({ limit: 5 });
    const [job] = (await queuedJobs()).docs;
    expect(job).toBeDefined();
    expect(job?.totalTried).toBe(1);
    expect(job?.hasError).toBeFalsy(); // retries left
    // Exponential backoff: the next attempt is scheduled in the future, so an immediate pass skips it.
    expect(new Date(job?.waitUntil ?? 0).getTime()).toBeGreaterThan(Date.now());
    send.mockClear().mockResolvedValue(undefined);
    await payload.jobs.run({ limit: 5 });
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses to run or queue jobs for a request, whoever asks", async () => {
    const access = payload.config.jobs.access;
    const req = { user: { id: 1, collection: "users", roles: ["superAdmin"] } } as never;
    expect(await access?.run?.({ req })).toBe(false);
    expect(await access?.queue?.({ req })).toBe(false);
    await expect(
      payload.find({ collection: "payload-jobs", overrideAccess: false }),
    ).rejects.toThrow();
  });
});

async function seedUser(email: string) {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    overrideAccess: true,
    limit: 1,
  });
  const user = docs[0];
  if (user === undefined) {
    throw new Error(`seed user missing: ${email}`);
  }
  return { ...user, collection: "users" as const };
}

/** Runs the worker's pass until the job has used every try, skipping the backoff waits. */
async function failForGood(): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const [job] = (await queuedJobs()).docs;
    if (job === undefined || job.hasError === true) {
      return;
    }
    await payload.update({
      collection: "payload-jobs",
      id: job.id,
      data: { waitUntil: null },
      overrideAccess: true,
    });
    await payload.jobs.run({ limit: 5 });
  }
}

describe("jobs in the admin (Task 3.5a)", () => {
  const VERIFY_URL = "http://upwilling.localhost:3000/compte/verification?token=synthetic-secret";

  it("ends a job that keeps failing as failed, with its error and every try counted", async () => {
    vi.spyOn(payload, "sendEmail").mockRejectedValue(new Error("SMTP unavailable (synthetic)"));
    await queueEmail(payload, {
      to: "test@example.test",
      template: "verifyEmail",
      site: "upwilling",
      url: VERIFY_URL,
    });
    await failForGood();
    const [job] = (await queuedJobs()).docs;
    expect(job?.hasError).toBe(true);
    // The first try plus the five retries of sendEmail (send-email.ts).
    expect(job?.totalTried).toBe(6);
    expect(JSON.stringify(job?.log)).toContain("SMTP unavailable (synthetic)");
  });

  it("lets super admins read the list, without the recipient or the link, and nobody else", async () => {
    vi.spyOn(payload, "sendEmail").mockRejectedValue(new Error("SMTP unavailable (synthetic)"));
    await queueEmail(payload, {
      to: "destinataire@example.test",
      template: "verifyEmail",
      site: "upwilling",
      url: VERIFY_URL,
    });
    await payload.jobs.run({ limit: 5 });

    const admin = await seedUser(SEED_ADMIN.email);
    const list = await payload.find({
      collection: "payload-jobs",
      overrideAccess: false,
      user: admin,
    });
    expect(list.totalDocs).toBe(1);
    const job = list.docs[0];
    expect(job?.taskSlug).toBe("sendEmail");
    expect(job?.totalTried).toBe(1);
    const text = JSON.stringify(job);
    expect(text).not.toContain("destinataire@example.test");
    expect(text).not.toContain("synthetic-secret");
    expect(job?.input ?? {}).toEqual({});
    expect(job?.log ?? []).toEqual([]);

    for (const email of [
      SEED_STAFF.upwilling.email,
      SEED_STAFF.careerboost.email,
      SEED_TRAINER.email,
      SEED_PUBLIC.email,
    ]) {
      const user = await seedUser(email);
      await expect(
        payload.find({ collection: "payload-jobs", overrideAccess: false, user }),
      ).rejects.toThrow();
    }
  });

  it("is read-only, even for a super admin", async () => {
    await queueEmail(payload, { to: "test@example.test", template: "test", site: "careerboost" });
    const admin = await seedUser(SEED_ADMIN.email);
    const [job] = (await queuedJobs()).docs;
    await expect(
      payload.update({
        collection: "payload-jobs",
        id: job?.id ?? 0,
        data: { queue: "other" },
        overrideAccess: false,
        user: admin,
      }),
    ).rejects.toThrow();
    await expect(
      payload.delete({
        collection: "payload-jobs",
        id: job?.id ?? 0,
        overrideAccess: false,
        user: admin,
      }),
    ).rejects.toThrow();
  });

  it("deletes failed jobs after 90 days, and nothing that is waiting", async () => {
    vi.spyOn(payload, "sendEmail").mockRejectedValue(new Error("SMTP unavailable (synthetic)"));
    await queueEmail(payload, { to: "test@example.test", template: "test", site: "careerboost" });
    await failForGood();
    await queueEmail(payload, { to: "test@example.test", template: "test", site: "upwilling" });
    expect((await queuedJobs()).totalDocs).toBe(2);

    const day = 24 * 60 * 60 * 1000;
    expect(await deleteOldJobs(payload, new Date(Date.now() + 89 * day))).toBe(0);
    expect(await deleteOldJobs(payload, new Date(Date.now() + 91 * day))).toBe(1);
    const left = (await queuedJobs()).docs;
    expect(left).toHaveLength(1);
    expect(left[0]?.hasError).toBeFalsy();
  });
});

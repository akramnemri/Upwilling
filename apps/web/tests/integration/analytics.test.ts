import { sql } from "@payloadcms/db-postgres";
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
  type Payload,
} from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, SEED_STAFF, SEED_TRAINER, seed } from "../../scripts/seed-data";
import { getLogger } from "../../src/lib/logger";
import { eventDay } from "../../src/modules/analytics/definitions";
import { recordEvent } from "../../src/modules/analytics/server";
import { deleteOldEvents } from "../../src/modules/analytics/services/retention";
import { storeSubmission } from "../../src/modules/forms/services/submissions";
import type { Submission } from "../../src/modules/forms/validation";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";

// Server events (Task 5.8a, ADR-028) against a real database: what is counted, what is never stored, who reads it,
// and that a failed event never costs the message it counts.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

type Site = "upwilling" | "careerboost";
type ActingUser = User & { collection: "users" };
const SITES: readonly Site[] = ["upwilling", "careerboost"];
const other = (site: Site): Site => (site === "upwilling" ? "careerboost" : "upwilling");

let payload: Payload;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;
const manager = {} as Record<Site, ActingUser>;

const asUser = (user: ActingUser) => ({ user, overrideAccess: false as const });

async function actingUser(email: string): Promise<ActingUser> {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
  });
  const user = docs[0];
  if (user === undefined) {
    throw new Error(`user ${email} is missing`);
  }
  return { ...user, collection: "users" };
}

const execute = (query: ReturnType<typeof sql>) =>
  (
    payload.db as unknown as {
      drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
    }
  ).drizzle.execute(query);

const measure = (site: Site, audienceMeasurement: boolean | null) =>
  payload.update({
    collection: "site-settings",
    id: settingsId[site],
    data: { features: { audienceMeasurement } },
    overrideAccess: true,
  });

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  const settings = await payload.find({
    collection: "site-settings",
    depth: 1,
    overrideAccess: true,
  });
  for (const doc of settings.docs) {
    if (typeof doc.tenant === "object" && doc.tenant !== null) {
      tenantId[doc.tenant.slug] = doc.tenant.id;
      settingsId[doc.tenant.slug] = doc.id;
    }
  }
  for (const site of SITES) {
    const email = `responsable.${site}@example.test`;
    await payload.create({
      collection: "users",
      data: {
        email,
        password: "synthetic-password-1",
        roles: ["staff"],
        tenants: [{ tenant: tenantId[site], role: "manager" }],
        _verified: true,
      },
      overrideAccess: true,
    });
    manager[site] = await actingUser(email);
  }
}, 120_000);

beforeEach(async () => {
  for (const site of SITES) {
    await measure(site, true);
  }
  // Jobs last: changing the settings queues a cache refresh.
  for (const collection of ["analytics-events", "form-submissions", "payload-jobs"] as const) {
    await payload.delete({ collection, where: {}, overrideAccess: true });
  }
});

afterAll(async () => {
  await payload.destroy();
});

const contact = (message = "Bonjour, ceci est un message synthétique."): Submission => ({
  kind: "contact",
  name: "Prénom Exemple",
  email: "personne@example.test",
  subject: "Objet synthétique",
  message,
});
const volunteer = (): Submission => ({
  kind: "volunteer",
  name: "Prénom Exemple",
  email: "personne@example.test",
  phone: "01 02 03 04 05",
  interests: ["events"],
  availability: "monthly",
  message: "Bonjour, ceci est une motivation synthétique.",
});

const rows = async () => (await execute(sql`SELECT * FROM "analytics_events" ORDER BY "id"`)).rows;
const names = async () => (await rows()).map((row) => row.event_name);
const count = async (collection: "form-submissions" | "payload-jobs") =>
  (await payload.count({ collection, overrideAccess: true })).totalDocs;

/** Runs `during` with a table or column renamed, so PostgreSQL itself refuses the statement. */
async function whileBroken(
  breakIt: ReturnType<typeof sql>,
  repair: ReturnType<typeof sql>,
  during: () => Promise<void>,
): Promise<void> {
  await execute(breakIt);
  try {
    await during();
  } finally {
    await execute(repair);
  }
}

describe("counting messages", () => {
  it("records one event per message, with the day, the site and the name only", async () => {
    // 23:30 UTC: the next day in Paris.
    const now = new Date("2027-01-31T23:30:00Z");
    await storeSubmission(payload, "careerboost", volunteer(), now);
    await storeSubmission(payload, "upwilling", contact(), now);

    const stored = await rows();
    expect(stored).toHaveLength(2);
    // Every column of the table: a new one must be thought about here.
    expect(Object.keys(stored[0] ?? {}).sort()).toEqual([
      "event_name",
      "id",
      "occurred_at",
      "properties",
      "tenant_id",
    ]);
    expect(stored).toMatchObject([
      {
        event_name: "volunteer_application_received",
        tenant_id: tenantId.careerboost,
        properties: {},
      },
      { event_name: "contact_message_received", tenant_id: tenantId.upwilling, properties: {} },
    ]);
    for (const row of stored) {
      expect(new Date(String(row.occurred_at)).toISOString()).toBe("2027-02-01T12:00:00.000Z");
    }
  });

  it("does not count a duplicate, even when both arrive at once", async () => {
    await Promise.all(
      Array.from({ length: 5 }, () => storeSubmission(payload, "careerboost", contact())),
    );
    await storeSubmission(payload, "careerboost", contact());
    expect(await names()).toEqual(["contact_message_received"]);
  });

  it("does not count company requests yet", async () => {
    const result = await storeSubmission(payload, "upwilling", {
      kind: "inCompanyRequest",
      name: "Prénom Exemple",
      email: "personne@example.test",
      phone: "",
      company: "Entreprise synthétique",
      participants: 5,
      training: null,
      message: "Bonjour, ceci est un besoin synthétique.",
    });
    expect(result.outcome).toBe("stored");
    expect(await rows()).toEqual([]);
  });

  it("counts nothing when the message itself is not saved", async () => {
    const queue = vi
      .spyOn(payload.jobs, "queue")
      .mockRejectedValue(new Error("queue refused (synthetic)"));
    await expect(storeSubmission(payload, "careerboost", contact())).rejects.toThrow();
    queue.mockRestore();
    expect(await rows()).toEqual([]);
  });

  it("disappears with the change it counts when that is rolled back afterwards", async () => {
    const req = await createLocalReq({}, payload);
    await initTransaction(req);
    await recordEvent(req, "careerboost", { name: "contact_message_received" });
    await killTransaction(req);
    expect(await rows()).toEqual([]);
  });

  it("also works outside a transaction", async () => {
    const req = await createLocalReq({}, payload);
    await recordEvent(req, "careerboost", { name: "contact_message_received" });
    expect(await names()).toEqual(["contact_message_received"]);
  });
});

describe("the switch « Mesure d’audience »", () => {
  it("is off after the seed and after the migration, and records nothing until it is on", async () => {
    const { rows: columns } = await execute(sql`
      SELECT "column_default" FROM information_schema.columns
      WHERE "table_name" = 'site_settings' AND "column_name" = 'features_audience_measurement'`);
    expect(columns).toEqual([{ column_default: "false" }]);

    for (const value of [false, null]) {
      await measure("careerboost", value);
      await storeSubmission(payload, "careerboost", contact(`Message synthétique ${value}.`));
    }
    expect(await count("form-submissions")).toBe(2);
    expect(await rows()).toEqual([]);

    // The other site decides for itself.
    await storeSubmission(payload, "upwilling", contact());
    expect((await rows()).map((row) => row.tenant_id)).toEqual([tenantId.upwilling]);
  });

  it("counts as off when the settings cannot be read, and the message is still saved", async () => {
    await whileBroken(
      sql`ALTER TABLE "site_settings" RENAME COLUMN "features_audience_measurement" TO "broken"`,
      sql`ALTER TABLE "site_settings" RENAME COLUMN "broken" TO "features_audience_measurement"`,
      async () => {
        const result = await storeSubmission(payload, "careerboost", contact());
        expect(result).toMatchObject({ outcome: "stored", notified: true });
      },
    );
    expect(await count("form-submissions")).toBe(1);
    expect(await rows()).toEqual([]);
  });
});

describe("a failed event", () => {
  it("is logged, and the message and its notification are still saved", async () => {
    const warn = vi.spyOn(getLogger(), "warn");
    await whileBroken(
      sql`ALTER TABLE "analytics_events" RENAME TO "analytics_events_broken"`,
      sql`ALTER TABLE "analytics_events_broken" RENAME TO "analytics_events"`,
      async () => {
        const result = await storeSubmission(payload, "careerboost", contact());
        expect(result).toMatchObject({ outcome: "stored", notified: true });
      },
    );
    expect(await count("form-submissions")).toBe(1);
    expect(await count("payload-jobs")).toBe(1);
    expect(await rows()).toEqual([]);

    expect(warn).toHaveBeenCalledTimes(1);
    const [fields] = warn.mock.calls[0] ?? [];
    warn.mockRestore();
    expect(fields).toMatchObject({ operation: "analytics.record", tenant: "careerboost" });
    expect(JSON.stringify(fields)).not.toMatch(/personne@|Prénom|synthétique/);
  });

  it("leaves the caller's transaction usable for what comes next", async () => {
    await whileBroken(
      sql`ALTER TABLE "analytics_events" RENAME TO "analytics_events_broken"`,
      sql`ALTER TABLE "analytics_events_broken" RENAME TO "analytics_events"`,
      async () => {
        const req = await createLocalReq({}, payload);
        await initTransaction(req);
        await recordEvent(req, "careerboost", { name: "contact_message_received" });
        await payload.create({
          collection: "form-submissions",
          data: { ...contact(), tenant: tenantId.careerboost, status: "new" },
          overrideAccess: true,
          req,
        });
        await commitTransaction(req);
      },
    );
    expect(await count("form-submissions")).toBe(1);
  });
});

describe("who reads the events", () => {
  beforeEach(async () => {
    for (const site of SITES) {
      await storeSubmission(payload, site, contact());
    }
  });

  const idOf = async (site: Site) =>
    Number((await rows()).find((row) => row.tenant_id === tenantId[site])?.id);

  it.each(SITES)("managers of %s read their own site only", async (site) => {
    const { docs } = await payload.find({
      collection: "analytics-events",
      depth: 0,
      ...asUser(manager[site]),
    });
    expect(docs.map((doc) => doc.tenant)).toEqual([tenantId[site]]);
    await expect(
      payload.findByID({
        collection: "analytics-events",
        id: await idOf(other(site)),
        ...asUser(manager[site]),
      }),
    ).rejects.toThrow();
  });

  it("super admins read both sites; editors, trainers, accounts and visitors read nothing", async () => {
    const all = await payload.find({
      collection: "analytics-events",
      ...asUser(await actingUser(SEED_ADMIN.email)),
    });
    expect(all.totalDocs).toBe(2);

    const refused = [
      await actingUser(SEED_STAFF.careerboost.email), // editor in the seed
      await actingUser(SEED_TRAINER.email),
      await actingUser(SEED_PUBLIC.email),
      undefined,
    ];
    const { hidden } = payload.collections["analytics-events"].config.admin;
    const isHidden = hidden as (args: { user: unknown }) => boolean;
    for (const user of refused) {
      const acting = { overrideAccess: false, ...(user === undefined ? {} : { user }) } as const;
      await expect(payload.find({ collection: "analytics-events", ...acting })).rejects.toThrow();
      await expect(payload.count({ collection: "analytics-events", ...acting })).rejects.toThrow();
      expect(isHidden({ user })).toBe(true);
    }
    expect(isHidden({ user: manager.careerboost })).toBe(false);
  });

  it("is append-only: nobody creates, changes or deletes one, not even a super admin", async () => {
    const id = await idOf("careerboost");
    for (const user of [manager.careerboost, await actingUser(SEED_ADMIN.email)]) {
      const one = { collection: "analytics-events", id, ...asUser(user) } as const;
      await expect(
        payload.create({
          collection: "analytics-events",
          data: {
            tenant: tenantId.careerboost,
            eventName: "contact_message_received",
            occurredAt: eventDay(new Date()).toISOString(),
          },
          ...asUser(user),
        }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        payload.update({ ...one, data: { eventName: "volunteer_application_received" } }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(payload.delete(one)).rejects.toMatchObject({ status: 403 });
    }
    expect(await rows()).toHaveLength(2);
  });
});

describe("retention", () => {
  it("deletes events older than 13 months on every site and keeps the rest", async () => {
    const at = (site: Site, date: string) =>
      storeSubmission(payload, site, contact(`Message synthétique du ${date}.`), new Date(date));
    await at("upwilling", "2026-04-14T10:00:00Z");
    await at("careerboost", "2026-04-14T10:00:00Z");
    await at("careerboost", "2026-04-15T10:00:00Z");
    const now = new Date("2027-05-15T03:00:00Z");
    expect(await deleteOldEvents(payload, now)).toBe(2);
    expect((await rows()).map((row) => new Date(String(row.occurred_at)).toISOString())).toEqual([
      "2026-04-15T12:00:00.000Z",
    ]);
    expect(await deleteOldEvents(payload, now)).toBe(0);
  });
});

import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, SEED_PUBLIC, seed } from "../../scripts/seed-data";
import { DAILY_STEPS, WAITING_STEPS } from "../../src/jobs/daily-steps";
import { getLogger } from "../../src/lib/logger";
import { detachOldReservations } from "../../src/modules/catalog/services/old-reservations";
import { eraseUnconfirmedAccounts } from "../../src/modules/core/accounts/unconfirmed-accounts";
import { MAX_ERASED_PER_RUN } from "../../src/modules/core/retention";
import { eraseForgottenInvitations } from "../../src/modules/lms/services/enrollment-data";
import { eraseUnpaidMembers } from "../../src/modules/membership/services/unpaid-members";
import config from "../../src/payload.config";
import { type ActingUser, deleteInvoices, findActingUser, loadSiteIds, type Site } from "./support";

// What the worker erases (Task 9.1, DA-09, docs/analytics/retention.md): past its period, once, and never the accounts' records.
// People are synthetic.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const DAY_MS = 86_400_000;
const system = { overrideAccess: true, depth: 0 } as const;
const ago = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

let payload: Payload;
let person: ActingUser;
let sequence = 0;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;

type Row = Record<string, unknown>;
const execute = async (query: ReturnType<typeof sql>) =>
  (
    await (
      payload.db as unknown as { drizzle: { execute: (q: unknown) => Promise<{ rows: Row[] }> } }
    ).drizzle.execute(query)
  ).rows;
const table = (name: string) =>
  execute(sql`SELECT * FROM ${sql.raw(`"${name}"`)} ORDER BY 1, 2, 3`);
const insert = async (name: string, data: Row): Promise<number> => {
  const columns = sql.raw(
    Object.keys(data)
      .map((column) => `"${column}"`)
      .join(", "),
  );
  const values = sql.join(
    Object.values(data).map((value) => sql`${value}`),
    sql`, `,
  );
  const [row] = await execute(
    sql`INSERT INTO ${sql.raw(`"${name}"`)} (${columns}) VALUES (${values}) RETURNING "id"`,
  );
  return Number(row?.id);
};

const newAccount = (data: Row = {}) =>
  insert("users", { email: `compte-${String(++sequence)}@example.test`, ...data });
const newOrder = async (prefix: string, status: string, site: Site, createdAt = ago(0)) => {
  const reference = `${prefix}${String(++sequence)}`;
  const id = await insert("orders", {
    reference,
    status,
    tenant_id: tenantId[site],
    total_cents: 2000,
    currency: "eur",
    customer_name: "Personne Exemple",
    customer_email: "personne@example.test",
    created_at: createdAt,
    updated_at: createdAt,
    paid_at: status === "paid" ? createdAt : null,
  });
  await insert("orders_items", {
    _order: 1,
    _parent_id: id,
    id: `ligne-${reference}`,
    label: "Exemple",
    quantity: 1,
    unit_price_cents: 2000,
  });
  return { id, reference };
};
const newMembership = async (
  status: string,
  orderStatus: string,
  createdAt: string,
  data: Row = {},
) => {
  const order = await newOrder("adhesion-", orderStatus, "careerboost", createdAt);
  const id = await insert("memberships", {
    status,
    order_reference: order.reference,
    tenant_id: tenantId.careerboost,
    member_id: person.id,
    plan_name: "Formule",
    amount_cents: 2000,
    duration_months: 12,
    created_at: createdAt,
    updated_at: createdAt,
    ...data,
  });
  return { id, order: order.id };
};
let training = 0;
const newSession = (endedAt: string) =>
  insert("public_sessions", {
    status: "open",
    tenant_id: tenantId.upwilling,
    training_id: training,
    starts_at: new Date(Date.parse(endedAt) - 3_600_000).toISOString(),
    startsat_tz: "Europe/Paris",
    ends_at: endedAt,
    endsat_tz: "Europe/Paris",
    location: "Exempleville",
    capacity: 10,
  });
const seat = (session: number, status: string, data: Row = {}) =>
  insert("seat_reservations", {
    session_id: session,
    status,
    tenant_id: tenantId.upwilling,
    participant_id: person.id,
    ...data,
  });

/** Every step, as if it were that day; the ones waiting for a decision too, unless told otherwise. */
const runAll = async (now: Date, steps = [...DAILY_STEPS, ...WAITING_STEPS]) => {
  for (const { name, run } of steps) {
    const step = run as (client: Payload, at: Date) => Promise<number>;
    await expect(step(payload, now), name).resolves.toBeTypeOf("number");
  }
};

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  person = await findActingUser(payload, SEED_PUBLIC.email);
  training = Number((await execute(sql`SELECT "id" FROM "trainings" LIMIT 1`))[0]?.id);
}, 120_000);

beforeEach(async () => {
  await deleteInvoices(payload);
  for (const name of [
    "receipts",
    "donations",
    "company_orders",
    "memberships",
    "orders",
    "seat_reservations",
    "enrollments",
  ]) {
    await execute(sql`DELETE FROM ${sql.raw(`"${name}"`)}`);
  }
});

afterAll(async () => {
  await payload.destroy();
});

describe("accounts never confirmed", () => {
  const exists = async (id: number) =>
    (await execute(sql`SELECT 1 FROM "users" WHERE "id" = ${id}`)).length === 1;

  it("go after thirty days, once; the others stay, however old", async () => {
    const old = await newAccount({ created_at: ago(31) });
    const recent = await newAccount({ created_at: ago(29) });
    const confirmed = await newAccount({ created_at: ago(4000), _verified: true });
    const trainer = await newAccount({ created_at: ago(4000) });
    await insert("users_roles", { order: 1, parent_id: trainer, value: "trainer" });
    const onSite = await newAccount({ created_at: ago(4000) });
    await insert("users_tenants", {
      _order: 1,
      _parent_id: onSite,
      id: "ligne-site",
      tenant_id: tenantId.upwilling,
      role: "editor",
    });
    expect(await eraseUnconfirmedAccounts(payload)).toBe(1);
    expect(await Promise.all([old, recent, confirmed, trainer, onSite].map(exists))).toEqual([
      false,
      true,
      true,
      true,
      true,
    ]);
    expect(await eraseUnconfirmedAccounts(payload)).toBe(0);
  });

  it("a day handles a limited number, the next one the rest", async () => {
    await execute(sql`
      INSERT INTO "users" ("email", "created_at")
      SELECT 'lot-' || "n" || '@example.test', ${ago(40)}::timestamptz
      FROM generate_series(1, ${MAX_ERASED_PER_RUN + 3}) AS "n"`);
    expect(await eraseUnconfirmedAccounts(payload)).toBe(MAX_ERASED_PER_RUN);
    expect(await eraseUnconfirmedAccounts(payload)).toBe(3);
  });

  it("one confirmed at that very moment stays", async () => {
    const id = await newAccount({ created_at: ago(31) });
    const { pool } = payload.db as unknown as {
      pool: {
        connect: () => Promise<{ query: (text: string) => Promise<unknown>; release: () => void }>;
      };
    };
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`UPDATE "users" SET "_verified" = true WHERE "id" = ${String(id)}`);
      const erasing = eraseUnconfirmedAccounts(payload);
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
      await client.query("COMMIT");
      expect(await erasing).toBe(0);
    } finally {
      client.release();
    }
    expect(await exists(id)).toBe(true);
  });
});

describe("memberships never paid", () => {
  const people = async ({ id, order }: { id: number; order: number }) => {
    const [membership] = await execute(
      sql`SELECT "member_id" FROM "memberships" WHERE "id" = ${id}`,
    );
    const [paid] = await execute(sql`SELECT "customer_email" FROM "orders" WHERE "id" = ${order}`);
    return [membership?.member_id !== null, paid?.customer_email !== null];
  };

  it("are forgotten after a year; paid, to refund, waiting or recent ones are not", async () => {
    const old = ago(400);
    const abandoned = await newMembership("cancelled", "cancelled", old);
    const kept = [
      await newMembership("cancelled", "cancelled", ago(350)),
      await newMembership("expired", "paid", old, {
        paid_at: old,
        starts_at: old,
        ends_at: ago(35),
      }),
      await newMembership("cancelled", "paid", old, { paid_at: old, to_refund: true }),
      await newMembership("pending_payment", "awaiting_payment", old),
    ];
    const warn = vi.spyOn(getLogger(), "warn");
    expect(await eraseUnpaidMembers(payload)).toBe(2);
    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
      { operation: "membership.eraseUnpaidMembers", undecided: 1 },
    ]);
    warn.mockRestore();
    expect(await people(abandoned)).toEqual([false, false]);
    for (const membership of kept) {
      expect(await people(membership)).toEqual([true, true]);
    }
    expect(await eraseUnpaidMembers(payload)).toBe(0);
  });
});

describe("seats never had", () => {
  it("are anonymous a year after the session; confirmed ones do not change", async () => {
    const past = await newSession(ago(370));
    const recent = await newSession(ago(300));
    const states = ["waitlisted", "released", "expired"];
    const forgotten = [];
    for (const status of states) {
      forgotten.push(await seat(past, status));
      await seat(recent, status);
    }
    const confirmed = await seat(past, "confirmed", { participant_id: await newAccount() });
    expect(await detachOldReservations(payload)).toBe(3);
    const left = await execute(
      sql`SELECT "id" FROM "seat_reservations" WHERE "participant_id" IS NULL ORDER BY "id"`,
    );
    expect(left.map(({ id }) => id)).toEqual(forgotten);
    expect(left.map(({ id }) => id)).not.toContain(confirmed);
    expect(await detachOldReservations(payload)).toBe(0);
  });
});

describe("invitations to a course nobody opened", () => {
  it("go after a year without an end; one sent again, opened, or with an end is not touched", async () => {
    const [course] = await execute(sql`SELECT "id" FROM "courses" LIMIT 1`);
    const invitation = (data: Row = {}) =>
      insert("enrollments", {
        email: `invite-${String(++sequence)}@example.test`,
        course_id: course?.id,
        status: "invited",
        origin: "manager",
        tenant_id: tenantId.upwilling,
        starts_at: ago(400),
        link_expires_at: ago(370),
        updated_at: ago(400),
        ...data,
      });
    await invitation();
    await invitation({ link_expires_at: null });
    const kept = [
      await invitation({ updated_at: ago(360) }),
      await invitation({ link_expires_at: inDays(3).toISOString() }),
      await invitation({ ends_at: inDays(30).toISOString() }),
      await invitation({ status: "active", learner_id: person.id, claimed_at: ago(400) }),
    ];
    expect(await eraseForgottenInvitations(payload)).toBe(2);
    expect((await table("enrollments")).map(({ id }) => id)).toEqual(kept);
    expect(await eraseForgottenInvitations(payload)).toBe(0);
  });
});

describe("all the daily steps together", () => {
  it("never touch an accounting record or a confirmed seat, even in twenty years", async () => {
    const today = ago(0);
    const membership = await newMembership("expired", "paid", today, {
      paid_at: today,
      starts_at: ago(400),
      ends_at: ago(35),
    });
    await insert("receipts", {
      number: "RECU-EXEMPLE-1",
      payer_name: "Personne Exemple",
      issued_at: today,
      emailed_at: today,
      kind: "membership",
      order_id: membership.order,
      account_id: person.id,
      tenant_id: tenantId.careerboost,
      year: 2026,
      sequence: 1,
      content: JSON.stringify({}),
      pdf: "JVBERi0=",
    });
    const gift = await newOrder("don-", "paid", "careerboost");
    await insert("donations", {
      status: "received",
      tenant_id: tenantId.careerboost,
      amount_cents: 2000,
      paid_at: today,
      order_reference: gift.reference,
    });
    const session = await newSession(today);
    const sale = await newOrder("session-", "paid", "upwilling");
    const company = await insert("company_orders", {
      status: "confirmed",
      tenant_id: tenantId.upwilling,
      session_id: session,
      training_title: "Formation",
      seats: 1,
      unit_price_cents: 2000,
      total_cents: 2000,
      vat_note: "Exemple",
      paid_at: today,
      company_name: "Société Exemple",
      siren: "123456782",
      billing_address: "1 rue de l’Exemple",
      contact_name: "Personne Exemple",
      buyer_id: person.id,
      order_reference: sale.reference,
    });
    await execute(sql`
      INSERT INTO "company_orders_participants" ("_order", "_parent_id", "id", "name", "email")
      VALUES (1, ${company}, 'participant-1', 'Personne Exemple', 'personne@example.test')`);
    await seat(session, "confirmed", { participant_id: null, company_order_id: company });
    await seat(session, "confirmed");
    await insert("invoices", {
      number: "UW-EXEMPLE-1",
      kind: "invoice",
      customer_name: "Société Exemple",
      total_cents: 2000,
      issued_on: today,
      paid_on: today,
      emailed_at: today,
      order_id: sale.id,
      order_reference: sale.reference,
      account_id: person.id,
      tenant_id: tenantId.upwilling,
      sequence: 1,
      content: JSON.stringify({}),
      pdf: "JVBERi0=",
    });
    const records = [
      "orders",
      "receipts",
      "invoices",
      "donations",
      "memberships",
      "company_orders",
      "company_orders_participants",
      "seat_reservations",
      "stripe_events",
    ];
    const before = await Promise.all(records.map(table));
    // The proof needs something in each of them; Stripe's events hold no name.
    expect(before.slice(0, -1).every((rows) => rows.length > 0)).toBe(true);
    await runAll(inDays(20 * 365));
    expect(await Promise.all(records.map(table))).toEqual(before);
    // Nor the accounts of people who confirmed their address.
    expect((await findActingUser(payload, SEED_PUBLIC.email)).id).toBe(person.id);
    expect((await findActingUser(payload, SEED_ADMIN.email)).email).toBe(SEED_ADMIN.email);
  });

  it("leave a transfer still awaited as it is, with its invoice and its seats, however late", async () => {
    const dueOn = ago(5);
    const order = await newOrder("session-", "awaiting_payment", "upwilling", ago(60));
    const session = await newSession(inDays(60).toISOString());
    const company = await insert("company_orders", {
      status: "pending_payment",
      payment_method: "transfer",
      purchase_order_number: "BC-EXEMPLE",
      due_on: dueOn,
      held_until: inDays(3).toISOString(),
      tenant_id: tenantId.upwilling,
      session_id: session,
      training_title: "Formation",
      seats: 1,
      unit_price_cents: 2000,
      total_cents: 2000,
      vat_note: "Exemple",
      company_name: "Société Exemple",
      siren: "123456782",
      billing_address: "1 rue de l’Exemple",
      contact_name: "Personne Exemple",
      buyer_id: person.id,
      order_reference: order.reference,
      created_at: ago(60),
      updated_at: ago(60),
    });
    await execute(sql`
      INSERT INTO "company_orders_participants" ("_order", "_parent_id", "id", "name", "email")
      VALUES (1, ${company}, 'participant-2', 'Personne Exemple', 'personne@example.test')`);
    await seat(session, "held", {
      participant_id: null,
      company_order_id: company,
      expires_at: inDays(3).toISOString(),
    });
    await insert("invoices", {
      number: "UW-EXEMPLE-2",
      kind: "invoice",
      customer_name: "Société Exemple",
      total_cents: 2000,
      issued_on: ago(60),
      due_on: dueOn,
      emailed_at: ago(60),
      order_id: order.id,
      order_reference: order.reference,
      account_id: person.id,
      tenant_id: tenantId.upwilling,
      sequence: 2,
      content: JSON.stringify({}),
      pdf: "JVBERi0=",
    });
    const names = [
      "orders",
      "invoices",
      "seat_reservations",
      "company_orders",
      "company_orders_participants",
    ];
    // A reminder is noted on the order while its seats are kept: the only change allowed.
    const read = async () =>
      (await Promise.all(names.map(table))).map((rows) =>
        rows.map(({ updated_at: _changed, late_reminder_at: _late, ...row }) => row),
      );
    const before = await read();
    expect(before.every((rows) => rows.length === 1)).toBe(true);
    for (const now of [new Date(), inDays(40), inDays(20 * 365)]) {
      await runAll(now);
      expect(await read()).toEqual(before);
    }
    const [reminded] = await table("company_orders");
    expect(reminded?.late_reminder_at).not.toBeNull();
  });

  it("leave alone, for now, what waits for the PO's decision", async () => {
    expect(WAITING_STEPS.map(({ name }) => name)).toEqual(["unpaid-members", "old-reservations"]);
    await newMembership("cancelled", "cancelled", ago(4000));
    await seat(await newSession(ago(4000)), "released");
    const names = ["memberships", "orders", "seat_reservations"];
    const before = await Promise.all(names.map(table));
    await runAll(new Date(), [...DAILY_STEPS]);
    expect(await Promise.all(names.map(table))).toEqual(before);
  });

  it("change nothing of what is recent", async () => {
    await newAccount();
    await newMembership("cancelled", "cancelled", ago(20));
    await newOrder("don-", "cancelled", "careerboost", ago(20));
    await seat(await newSession(ago(20)), "released");
    await payload.create({
      collection: "form-submissions",
      data: {
        tenant: tenantId.upwilling,
        kind: "contact",
        status: "new",
        name: "Personne Exemple",
        email: "personne@example.test",
        message: "Bonjour",
      },
      ...system,
    });
    const names = ["users", "orders", "memberships", "seat_reservations", "form_submissions"];
    const before = await Promise.all(names.map(table));
    await runAll(new Date());
    expect(await Promise.all(names.map(table))).toEqual(before);
  });
});

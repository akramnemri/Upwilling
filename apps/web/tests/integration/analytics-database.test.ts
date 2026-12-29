import { sql } from "@payloadcms/db-postgres";
import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { SEED_SESSION_TRAINING } from "../../scripts/seed-catalog";
import { seed } from "../../scripts/seed-data";
import { createMaintenance } from "../../src/jobs/maintenance";
import type { Logger } from "../../src/lib/logger";
import { copyForAnalysts } from "../../src/modules/analytics/database/copy";
import {
  columnsOf,
  COPY_SCHEMA,
  COPY_TABLE_NAMES,
  type CopyTable,
} from "../../src/modules/analytics/database/tables";
import { deleteOldEvents } from "../../src/modules/analytics/services/retention";
import config from "../../src/payload.config";
import {
  connect,
  type ConnectedClient,
  createAnalyticsDatabase,
  dropAnalyticsDatabase,
} from "./analytics-database-setup";
import { loadSiteIds, type Site } from "./support";

// The analytics database (Task 9.2, DA-07, ADR-044), with its two real roles: who can do what, what may be in it, and nobody to be
// recognised. Companies and people are synthetic.
vi.mock("../../src/modules/core/revalidation/send", () => ({ sendRevalidation: vi.fn() }));

const NOW = new Date("2027-06-20T10:00:00Z");
const MAY = "2027-05-01";
const SECRETS = ["Entreprise Secrète", "secret-", "123456789", "Adresse Secrète"];

let payload: Payload;
let addresses: Awaited<ReturnType<typeof createAnalyticsDatabase>>;
let reader: ConnectedClient;
let training = 0;
let session = 0;
let serial = 0;
const tenantId = {} as Record<Site, number>;
const settingsId = {} as Record<Site, number>;

const execute = async (query: ReturnType<typeof sql>) =>
  (
    await (
      payload.db as unknown as {
        drizzle: { execute: (q: unknown) => Promise<{ rows: Record<string, unknown>[] }> };
      }
    ).drizzle.execute(query)
  ).rows;

const copy = (now = NOW) => copyForAnalysts(payload, { now, url: addresses.writer.analytics });
/** The reader's own question. Months come back as text. */
const ask = async (table: CopyTable, where = "true") =>
  (
    await reader.query(
      `SELECT to_jsonb(t) AS "row" FROM ${COPY_SCHEMA}.${table} t WHERE ${where} ORDER BY t::text COLLATE "C"`,
    )
  ).rows.map(({ row }) => row as Record<string, unknown>);

async function newSession(trainingId: number, startsAt = "2027-05-12T08:00:00Z") {
  const [row] = await execute(sql`
    INSERT INTO "public_sessions" ("tenant_id", "status", "training_id", "starts_at", "ends_at", "location", "capacity")
    VALUES (${tenantId.upwilling}, 'open', ${trainingId}, ${startsAt}::timestamptz, ${startsAt}::timestamptz + interval '8 hours',
      'Paris', 12) RETURNING "id"`);
  return Number(row?.id);
}

/** Orders paid by as many companies, or by one when `siren` is given. */
async function paidOrders(
  count: number,
  {
    siren,
    seats = 1,
    of = session,
    paidAt = "2027-05-20T10:00:00Z",
    recordedAt = null,
  }: {
    siren?: string;
    seats?: number;
    of?: number;
    paidAt?: string;
    recordedAt?: string | null;
  } = {},
) {
  for (let index = 0; index < count; index += 1) {
    serial += 1;
    await execute(sql`
      INSERT INTO "company_orders" ("tenant_id", "status", "session_id", "training_title", "seats", "unit_price_cents", "total_cents",
        "vat_note", "order_reference", "paid_at", "payment_recorded_at", "company_name", "siren", "billing_address", "contact_name")
      VALUES (${tenantId.upwilling}, 'confirmed', ${of}, 'T', ${seats}, 45000, ${seats * 45_000}, 'TVA', ${`secret-${String(serial)}`},
        ${paidAt}::timestamptz, ${recordedAt}::timestamptz, 'Entreprise Secrète',
        ${siren ?? String(123_456_789 + serial)}, 'Adresse Secrète', 'Secrète')`);
  }
}

const events = (
  name: string,
  count: number,
  properties: Record<string, unknown> = {},
  day = "2027-05-10T12:00:00Z",
) =>
  execute(sql`
    INSERT INTO "analytics_events" ("tenant_id", "event_name", "occurred_at", "properties")
    SELECT ${tenantId.upwilling}::integer, ${name}::"enum_analytics_events_event_name", ${day}::timestamptz, ${JSON.stringify(properties)}::jsonb
    FROM generate_series(1, ${count}::integer)`);

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  await loadSiteIds(payload, tenantId, settingsId);
  const [row] = await execute(
    sql`SELECT "id" FROM "trainings" WHERE "slug" = ${SEED_SESSION_TRAINING}`,
  );
  training = Number(row?.id);
  await dropAnalyticsDatabase(payload);
  addresses = await createAnalyticsDatabase(payload);
  reader = await connect(payload, addresses.reader.analytics);
});

beforeEach(async () => {
  for (const table of [
    "seat_reservations",
    "company_orders",
    "public_sessions",
    "analytics_events",
    "analytics_page_views",
    "analytics_referrers",
    "memberships",
    "donations",
  ]) {
    await execute(sql`DELETE FROM ${sql.identifier(table)}`);
  }
  session = await newSession(training);
});

afterAll(async () => {
  await reader.end();
  await dropAnalyticsDatabase(payload);
  await payload.destroy();
});

describe("who can do what", () => {
  const refused = async (url: string, message: RegExp) => {
    await expect(connect(payload, url)).rejects.toThrow(message);
  };

  it("keeps both roles out of the application's database", async () => {
    for (const role of [addresses.writer, addresses.reader]) {
      await refused(role.application, /permission denied for database/);
    }
  });

  it("lets the reader read every table, and write nothing even without its read-only setting", async () => {
    await copy();
    for (const table of COPY_TABLE_NAMES) {
      await expect(ask(table)).resolves.toBeDefined();
    }
    const client = await connect(payload, addresses.reader.analytics);
    try {
      await client.query("SET default_transaction_read_only = off");
      for (const forbidden of [
        `DELETE FROM ${COPY_SCHEMA}.copy_info`,
        `UPDATE ${COPY_SCHEMA}.copy_info SET copied_at = now()`,
        `INSERT INTO ${COPY_SCHEMA}.donations (month) VALUES (now())`,
        `DROP TABLE ${COPY_SCHEMA}.copy_info`,
        `CREATE TABLE ${COPY_SCHEMA}.mine (id int)`,
        "CREATE TABLE public.mine (id int)",
        "CREATE TEMPORARY TABLE mine (id int)",
        "CREATE SCHEMA mine",
        "CREATE ROLE mine",
      ]) {
        await expect(client.query(forbidden), forbidden).rejects.toThrow(
          /permission denied|must be owner/,
        );
      }
    } finally {
      await client.end();
    }
  });

  it("gives neither role any power over the server", async () => {
    const rows = await execute(sql`
      SELECT "rolname" FROM pg_roles WHERE "rolname" LIKE 'test_analytics%'
        AND ("rolsuper" OR "rolcreatedb" OR "rolcreaterole" OR "rolreplication" OR "rolbypassrls")`);
    expect(rows).toEqual([]);
    const members = await execute(sql`
      SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r."oid" = m."member" WHERE r."rolname" LIKE 'test_analytics%'`);
    expect(members).toEqual([]);
  });

  it("can be prepared again, and keeps the reader out without a password", async () => {
    await copy();
    const without = await createAnalyticsDatabase(payload, { withReader: false });
    await refused(without.reader.analytics, /not permitted to log in|password/);
    addresses = await createAnalyticsDatabase(payload);
    // Only the new passwords open the two databases; what was copied is still there.
    const client = await connect(payload, addresses.reader.analytics);
    const { rows } = await client.query(
      `SELECT count(*)::int AS "n" FROM ${COPY_SCHEMA}.copy_info`,
    );
    await client.end();
    expect(rows).toEqual([{ n: 1 }]);
  });

  it("harms nothing when the address is the application's database", async () => {
    await expect(
      copyForAnalysts(payload, { now: NOW, url: addresses.application }),
    ).rejects.toThrow(/schema "stats" does not exist/);
    const [row] = await execute(sql`SELECT count(*)::int AS "n" FROM "public_sessions"`);
    expect(row).toEqual({ n: 1 });
  });
});

describe("what is in it", () => {
  /** Every table and column of the target, wherever it is, as its superuser sees it. */
  const structure = async () => {
    const owner = await connect(payload, addresses.owner);
    const { rows } = await owner.query(`
      SELECT table_schema || '.' || table_name || '.' || column_name AS "name", data_type AS "type"
      FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY 1`);
    await owner.end();
    return rows;
  };
  const allowed = COPY_TABLE_NAMES.flatMap((table) =>
    columnsOf(table).map(([name, { type }]) => ({ name: `${COPY_SCHEMA}.${table}.${name}`, type })),
  ).sort((a, b) => (a.name < b.name ? -1 : 1));
  const sorted = (rows: Record<string, unknown>[]) =>
    [...rows].sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1));

  it("holds the listed columns and no other", async () => {
    await copy();
    expect(sorted(await structure())).toEqual(allowed);
  });

  it("removes a column or a table that is not in the list, and stays readable", async () => {
    await copy();
    const writer = await connect(payload, addresses.writer.analytics);
    await writer.query(`ALTER TABLE ${COPY_SCHEMA}.donations ADD COLUMN email text`);
    await writer.query(`CREATE TABLE ${COPY_SCHEMA}.people (name text)`);
    await writer.end();
    expect(sorted(await structure())).not.toEqual(allowed);
    await copy();
    expect(sorted(await structure())).toEqual(allowed);
    await expect(ask("donations")).resolves.toEqual([]);
  });

  it("shows no name, address, reference or exact number of a full month", async () => {
    await paidOrders(12);
    await events("order_paid", 12, { training, session, seats: 3, reduction: "none" });
    await copy();
    const everything = JSON.stringify(
      await Promise.all(COPY_TABLE_NAMES.map((table) => ask(table))),
    );
    for (const secret of SECRETS) {
      expect(everything).not.toContain(secret);
    }
    expect(everything).not.toMatch(/"(orders|orders_paid|seats)": ?12/);
  });

  it("describes each table and column for the tool that reads it", async () => {
    await copy();
    const { rows } = await reader.query(`
      SELECT count(*) FILTER (WHERE col_description(a.attrelid, a.attnum) IS NULL)::int AS "missing",
        count(DISTINCT obj_description(c.oid))::int AS "tables"
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE c.relnamespace = '${COPY_SCHEMA}'::regnamespace AND c.relkind = 'r'`);
    expect(rows).toEqual([{ missing: 0, tables: COPY_TABLE_NAMES.length }]);
  });
});

describe("the numbers", () => {
  it("names a training from ten companies, and groups the others", async () => {
    const unpublished = await execute(sql`
      INSERT INTO "trainings" ("tenant_id", "slug", "_status") VALUES (${tenantId.upwilling}, 'pour-entreprise-secrete', 'draft')
      ON CONFLICT DO NOTHING RETURNING "id"`);
    const hidden = await newSession(Number(unpublished[0]?.id));
    await paidOrders(12, { seats: 2 });
    await paidOrders(11, { of: hidden });
    await copy();
    expect(await ask("paid_orders")).toEqual(
      [
        { month: MAY, training: "autres", orders: 10, seats: 10, amount_euros: 5000 },
        {
          month: MAY,
          training: SEED_SESSION_TRAINING,
          orders: 10,
          seats: 20,
          amount_euros: 10_800,
        },
      ].sort((a, b) => (a.training < b.training ? -1 : 1)),
    );
    expect(JSON.stringify(await ask("trainings"))).not.toContain("secrete");
    await execute(sql`DELETE FROM "public_sessions" WHERE "id" = ${hidden}`).catch(() => undefined);
  });

  it("shows nothing about one company, however many orders it pays", async () => {
    await paidOrders(15, { siren: "123456789" });
    await copy();
    expect(await ask("paid_orders")).toEqual([
      { month: MAY, training: "autres", orders: null, seats: null, amount_euros: null },
    ]);
  });

  it("counts a transfer in the month it was recorded, so a copied month does not change", async () => {
    await paidOrders(12);
    await copy();
    const before = await ask("paid_orders");
    // Received in May, written down on 18 June.
    await paidOrders(3, { recordedAt: "2027-06-18T09:00:00Z", seats: 40 });
    await copy();
    expect(await ask("paid_orders")).toEqual(before);
  });

  it("leaves out the current month, except for the page counters", async () => {
    await paidOrders(12, { paidAt: "2027-06-10T10:00:00Z" });
    await events("contact_message_received", 12, {}, "2027-06-10T12:00:00Z");
    await execute(sql`
      INSERT INTO "analytics_page_views" ("tenant_id", "day", "path", "views") VALUES
        (${tenantId.upwilling}, '2027-06-10', '/formations', 44), (${tenantId.upwilling}, '2027-06-10', '/a', 6),
        (${tenantId.upwilling}, '2027-06-11', '/b', 7)`);
    await copy();
    expect(await ask("paid_orders")).toEqual([]);
    expect(await ask("site_activity")).toEqual([]);
    expect(await ask("page_views")).toEqual([
      { month: "2027-06-01", site: "upwilling", page: "/formations", views: 40 },
      { month: "2027-06-01", site: "upwilling", page: "autres", views: 10 },
    ]);
  });

  it("puts a payment of the first hour in Paris in the right month", async () => {
    await paidOrders(12, { paidAt: "2027-04-30T22:30:00Z" });
    await copy();
    expect((await ask("paid_orders")).map(({ month }) => month)).toEqual([MAY]);
  });

  it("adds events up without the session, the seats or the day", async () => {
    await events("order_placed", 8, { training, session, seats: 1, reduced: false });
    await events("order_placed", 7, { training, session, seats: 2, payment: "transfer" });
    await events("order_cancelled", 9, { training, reason: "expired" });
    await events("order_paid", 14, { training, reduction: "code" });
    await copy();
    expect(await ask("order_funnel")).toEqual([
      expect.objectContaining({
        month: MAY,
        training: SEED_SESSION_TRAINING,
        orders_placed: 20,
        placed_by_transfer: null,
        cancelled_unpaid: null,
        orders_paid: 10,
        paid_with_reduction: 10,
      }),
    ]);
  });

  it("shows a course under its training, and nothing for a few learners", async () => {
    const [course] = await execute(sql`
      INSERT INTO "courses" ("tenant_id", "training_id") VALUES (${tenantId.upwilling}, ${training}) RETURNING "id"`);
    const own = { course: Number(course?.id) };
    await events("course_access_opened", 24, own, "2027-05-01T12:00:00Z");
    await events("course_progressed", 16, { ...own, percent: 25 }, "2027-05-01T12:00:00Z");
    await events("course_completed", 4, own, "2027-05-01T12:00:00Z");
    await events("course_access_opened", 9, own, "2027-04-01T12:00:00Z");
    await copy();
    const empty = {
      started: null,
      reached_25: null,
      reached_50: null,
      reached_75: null,
      completed: null,
      ended_unfinished: null,
    };
    expect(await ask("course_progress", `month = '${MAY}'`)).toEqual([
      {
        month: MAY,
        training: SEED_SESSION_TRAINING,
        ...empty,
        accesses_opened: 20,
        reached_25: 20,
      },
    ]);
    expect(await ask("course_progress", `month < '${MAY}'`)).toEqual([
      { month: "2027-04-01", training: "autres", ...empty, accesses_opened: null },
    ]);
  });

  it("adds up memberships and gifts of ten different people", async () => {
    await execute(sql`
      INSERT INTO "users" ("email") SELECT 'secret-' || n || '@example.test' FROM generate_series(1, 11) n
      ON CONFLICT DO NOTHING`);
    await execute(sql`
      INSERT INTO "memberships" ("tenant_id", "status", "member_id", "plan_name", "amount_cents", "duration_months", "paid_at",
        "starts_at", "ends_at", "order_reference")
      SELECT ${tenantId.careerboost}::integer, 'active', "id", 'P', 2500, 12, '2027-05-03T10:00:00Z', '2027-05-03', '2028-05-03', 'secret-m-' || "id"
      FROM "users" WHERE "email" LIKE 'secret-%'`);
    const gifts = (from: number, to: number, email: string) =>
      execute(sql`
        WITH "numbers" AS (SELECT generate_series(${from}::integer, ${to}::integer) AS n),
        "paid" AS (INSERT INTO "orders" ("tenant_id", "reference", "status", "total_cents", "customer_email")
          SELECT ${tenantId.careerboost}::integer, 'secret-d-' || n, 'paid', 2000, replace(${email}::text, '#', n::text) FROM "numbers")
        INSERT INTO "donations" ("tenant_id", "status", "amount_cents", "paid_at", "order_reference")
        SELECT ${tenantId.careerboost}::integer, 'received', 2000, '2027-05-04T10:00:00Z', 'secret-d-' || n FROM "numbers"`);
    await gifts(1, 12, "Secret-Donor@example.test");
    await copy();
    expect(await ask("memberships")).toEqual([
      { month: MAY, memberships: 10, renewals: null, amount_euros: 300 },
    ]);
    expect(await ask("donations")).toEqual([{ month: MAY, donations: null, amount_euros: null }]);
    await gifts(21, 40, "secret-#@example.test");
    await copy();
    expect(await ask("donations")).toEqual([{ month: MAY, donations: 30, amount_euros: 600 }]);
    await execute(sql`DELETE FROM "orders" WHERE "reference" LIKE 'secret-d-%'`);
  });

  it("never shows an amount thanks to buyers, members or donors who were erased", async () => {
    await paidOrders(9);
    await paidOrders(6, { siren: "" });
    await execute(sql`
      INSERT INTO "memberships" ("tenant_id", "status", "plan_name", "amount_cents", "duration_months", "paid_at",
        "starts_at", "ends_at", "order_reference")
      SELECT ${tenantId.careerboost}::integer, 'active', 'P', 2500, 12, '2027-05-03T10:00:00Z', '2027-05-03', '2028-05-03', 'secret-m-' || n
      FROM generate_series(1, 15) n`);
    await execute(sql`
      INSERT INTO "donations" ("tenant_id", "status", "amount_cents", "paid_at", "order_reference")
      SELECT ${tenantId.careerboost}::integer, 'received', 2000, '2027-05-04T10:00:00Z', 'secret-d-' || n
      FROM generate_series(1, 15) n`);
    await copy();
    for (const table of ["paid_orders", "memberships", "donations"] as const) {
      expect((await ask(table)).map((row) => row.amount_euros)).toEqual([null]);
    }
  });

  it("gives the sessions and their capacity exactly, never the people in them", async () => {
    await execute(sql`
      INSERT INTO "seat_reservations" ("tenant_id", "status", "session_id")
      SELECT ${tenantId.upwilling}::integer, 'confirmed', ${session}::integer FROM generate_series(1, 8)`);
    await copy();
    expect(await ask("session_seats")).toEqual([
      {
        month: MAY,
        training: SEED_SESSION_TRAINING,
        sessions: 1,
        seats_offered: 12,
        seats_taken: null,
      },
    ]);
  });
});

describe("each night", () => {
  it("replaces the copy: twice the same, and what was deleted is gone", async () => {
    await events("contact_message_received", 12);
    expect(await copy()).toBe(await copy());
    expect(await ask("copy_info")).toHaveLength(1);
    expect(await ask("site_activity")).toHaveLength(1);
    const later = new Date("2028-08-20T10:00:00Z");
    await deleteOldEvents(payload, later);
    await copy();
    expect(await ask("site_activity")).toEqual([]);
  });

  it("copies nothing older than what is kept, even if the source still has it", async () => {
    await paidOrders(12);
    await events("contact_message_received", 12);
    await copy(new Date("2028-08-20T10:00:00Z"));
    expect(await ask("paid_orders")).toEqual([]);
    expect(await ask("site_activity")).toEqual([]);
  });

  it("never shows a part: readers see the former copy until the new one is whole", async () => {
    await events("contact_message_received", 12);
    await copy();
    const former = await ask("copy_info");
    await events("contact_message_received", 20);
    const owner = await connect(payload, addresses.owner);
    // A line of the last table is held: the copy stops there, with all the other tables already replaced.
    await owner.query(`INSERT INTO ${COPY_SCHEMA}.donations (month) VALUES ('2027-05-01')`);
    await owner.query("BEGIN");
    await owner.query(`SELECT 1 FROM ${COPY_SCHEMA}.donations FOR UPDATE`);
    const running = copy(new Date("2027-06-21T10:00:00Z"));
    try {
      // Asked from another connection: inside a transaction, this view does not change.
      await vi.waitFor(
        async () => {
          const waiting = await execute(sql`
            SELECT 1 FROM pg_stat_activity WHERE "application_name" = 'upwilling-analytics-copy' AND "wait_event_type" = 'Lock'
              AND "query" LIKE 'DELETE%donations%'`);
          expect(waiting).toHaveLength(1);
        },
        { timeout: 8000, interval: 50 },
      );
      expect(await ask("copy_info")).toEqual(former);
      expect((await ask("site_activity"))[0]?.contact_messages).toBe(10);
    } finally {
      await owner.query("COMMIT");
      await owner.end();
      await running;
    }
    expect((await ask("site_activity"))[0]?.contact_messages).toBe(30);
    expect(await ask("copy_info")).not.toEqual(former);
  });

  it("keeps the former copy when the new one fails", async () => {
    await events("contact_message_received", 12);
    await copy();
    await events("contact_message_received", 20);
    const owner = await connect(payload, addresses.owner);
    await owner.query(`REVOKE INSERT ON ${COPY_SCHEMA}.donations FROM test_analytics_writer`);
    try {
      await expect(copy()).rejects.toThrow(/permission denied/);
      expect((await ask("site_activity"))[0]?.contact_messages).toBe(10);
    } finally {
      await owner.query(`GRANT INSERT ON ${COPY_SCHEMA}.donations TO test_analytics_writer`);
      await owner.end();
    }
    await copy();
    expect((await ask("site_activity"))[0]?.contact_messages).toBe(30);
  });

  it("two copies at once leave one", async () => {
    await events("contact_message_received", 12);
    await Promise.all([copy(), copy()]);
    expect(await ask("copy_info")).toHaveLength(1);
    expect(await ask("site_activity")).toHaveLength(1);
  });

  it("a database that is down is logged, and nothing else fails", async () => {
    const warn = vi.fn();
    const run = createMaintenance({
      loadPayload: () => Promise.resolve(payload),
      logger: { debug: vi.fn(), info: vi.fn(), warn } as unknown as Logger,
      steps: [
        {
          name: "analytics-copy",
          run: (own) =>
            copyForAnalysts(own, { url: "postgres://nobody:nothing@127.0.0.1:1/analytics" }),
        },
      ],
      everyMs: 1000,
      retryMs: 1000,
    });
    await expect(run()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("nothing");
    const [row] = await execute(sql`SELECT count(*)::int AS "n" FROM "public_sessions"`);
    expect(row).toEqual({ n: 1 });
  });
});

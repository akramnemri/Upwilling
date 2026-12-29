import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import type { AnalyticsEventName } from "../definitions";
import { reportMonths } from "../report";
import {
  type PayerLine,
  publishCounts,
  publishPayments,
  roundAll,
  roundCount,
} from "./small-numbers";
import type { CopyRows } from "./tables";

/**
 * What goes into the analytics database (Task 9.2, ADR-044), read from the application's: counted and grouped by the database, then
 * rounded. No name, address or account ever leaves the queries: payers are numbered again in each one.
 */

type Query = ReturnType<typeof sql>;
type Read = <Row>(query: Query) => Promise<Row[]>;
type Transaction = { execute: (query: Query) => Promise<{ rows: unknown[] }> };
type Database = {
  drizzle: {
    transaction: <Result>(
      work: (tx: Transaction) => Promise<Result>,
      config: { isolationLevel: "repeatable read"; accessMode: "read only" },
    ) => Promise<Result>;
  };
};

/**
 * A finished month waits a few days before it is copied, for the payments heard of late: Stripe tries again for three days. Once
 * copied it hardly changes, so two copies compared do not show one order.
 */
export const SETTLING_DAYS = 4;

const firstDay = (month: string): string => `${month}-01`;

/** The months of a copy: page counters up to the current one, everything else up to the last one settled. */
export function copiedMonths(now: Date): { first: string; lastFinished: string; current: string } {
  const months = reportMonths(now);
  const settled = reportMonths(new Date(now.getTime() - SETTLING_DAYS * 24 * 60 * 60 * 1000));
  const [current, first, lastFinished] = [months[0], months.at(-1), settled[1]];
  if (current === undefined || first === undefined || lastFinished === undefined) {
    throw new Error("no month to copy");
  }
  return {
    first: firstDay(first),
    lastFinished: firstDay(lastFinished),
    current: firstDay(current),
  };
}

export async function readSource(payload: Payload, now: Date): Promise<CopyRows> {
  const { drizzle } = payload.db as unknown as Database;
  // One snapshot: an order cannot be in one table and missing in the next.
  return drizzle.transaction(
    async (tx) => {
      await tx.execute(sql`SET LOCAL statement_timeout = '20s'`);
      const read: Read = async <Row>(query: Query) => (await tx.execute(query)).rows as Row[];
      return readTables(read, now);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** `timestamptz` in the month it had in Paris. */
const parisMonth = (column: Query): Query =>
  sql`to_char(${column} AT TIME ZONE 'Europe/Paris', 'YYYY-MM-01')`;

/** The public address of a published training; null for the others, whose title may name a client. */
const PUBLISHED = sql`(SELECT "id", "slug" FROM "trainings" WHERE "_status" = 'published')`;

async function readTables(read: Read, now: Date): Promise<CopyRows> {
  const { first, lastFinished, current } = copiedMonths(now);
  const finished = (month: Query): Query => sql`${month} BETWEEN ${first} AND ${lastFinished}`;
  const events = await readEvents(read, first, lastFinished);
  return {
    copy_info: [{ copied_at: now.toISOString(), first_month: first, last_month: lastFinished }],
    trainings: await read(sql`
      SELECT t."slug" AS "training", coalesce(l."title", t."slug") AS "title", t."theme"::text AS "theme",
        t."level"::text AS "level", t."format"::text AS "format", t."duration_hours", coalesce(t."on_quote", false) AS "on_quote"
      FROM "trainings" t LEFT JOIN "trainings_locales" l ON l."_parent_id" = t."id" AND l."_locale" = 'fr'
      WHERE t."_status" = 'published' ORDER BY t."slug"`),
    page_views: (await readCounter(read, "analytics_page_views", "path", first, current)).map(
      ({ month, site, name, views }) => ({ month, site, page: name, views }),
    ),
    referrers: (await readCounter(read, "analytics_referrers", "domain", first, current)).map(
      ({ month, site, name, views }) => ({ month, site, domain: name, visits: views }),
    ),
    site_activity: siteActivity(events),
    order_funnel: orderFunnel(events),
    course_progress: courseProgress(events),
    paid_orders: publishPayments(
      toPayerLines(
        await read<PaymentRow<"orders" | "seats">>(sql`
          SELECT "month", "name", CASE WHEN "who" IS NOT NULL THEN dense_rank() OVER (ORDER BY "who") END AS "payer", count(*) AS "orders",
            sum("seats") AS "seats", sum("cents") AS "cents"
          FROM (
            SELECT ${parisMonth(sql`coalesce(o."payment_recorded_at", o."paid_at")`)} AS "month", t."slug" AS "name",
              coalesce(nullif(regexp_replace(o."siren", '\\s', '', 'g'), ''), 'buyer ' || o."buyer_id") AS "who",
              o."seats", o."total_cents" AS "cents"
            FROM "company_orders" o
            LEFT JOIN "public_sessions" s ON s."id" = o."session_id"
            LEFT JOIN ${PUBLISHED} t ON t."id" = s."training_id"
            WHERE o."paid_at" IS NOT NULL
          ) AS "paid" WHERE ${finished(sql`"month"`)} GROUP BY "month", "name", "who"`),
        ["orders", "seats"],
      ),
    ).map(({ month, name, values, euros }) => ({
      month,
      training: name,
      ...values,
      amount_euros: euros,
    })),
    session_seats: await readSessionSeats(read, finished),
    memberships: publishPayments(
      toPayerLines(
        await read<PaymentRow<"memberships" | "renewals">>(sql`
          SELECT "month", NULL AS "name", CASE WHEN "who" IS NOT NULL THEN dense_rank() OVER (ORDER BY "who") END AS "payer", count(*) AS "memberships",
            count(*) FILTER (WHERE "renewal") AS "renewals", sum("cents") AS "cents"
          FROM (
            SELECT ${parisMonth(sql`"paid_at"`)} AS "month", "member_id" AS "who", "renewal_of_id" IS NOT NULL AS "renewal",
              "amount_cents" AS "cents"
            FROM "memberships" WHERE "paid_at" IS NOT NULL
          ) AS "paid" WHERE ${finished(sql`"month"`)} GROUP BY "month", "who"`),
        ["memberships", "renewals"],
      ),
    ).map(({ month, values, euros }) => ({ month, ...values, amount_euros: euros })),
    donations: publishPayments(
      toPayerLines(
        await read<PaymentRow<"donations">>(sql`
          SELECT "month", NULL AS "name", CASE WHEN "who" IS NOT NULL THEN dense_rank() OVER (ORDER BY "who") END AS "payer", count(*) AS "donations",
            sum("cents") AS "cents"
          FROM (
            SELECT ${parisMonth(sql`d."paid_at"`)} AS "month", nullif(lower(trim(o."customer_email")), '') AS "who", d."amount_cents" AS "cents"
            FROM "donations" d LEFT JOIN "orders" o ON o."reference" = d."order_reference" AND o."tenant_id" = d."tenant_id"
            WHERE d."paid_at" IS NOT NULL
          ) AS "paid" WHERE ${finished(sql`"month"`)} GROUP BY "month", "who"`),
        ["donations"],
      ),
    ).map(({ month, values, euros }) => ({ month, ...values, amount_euros: euros })),
  };
}

type PaymentRow<Key extends string> = {
  readonly month: string;
  readonly name: string | null;
  readonly payer: string | null;
} & Readonly<Record<Key | "cents", string>>;

/** PostgreSQL sends its large numbers as text. */
function toPayerLines<Key extends string>(
  rows: readonly PaymentRow<Key>[],
  keys: readonly Key[],
): PayerLine<Key>[] {
  return rows.map((row) => ({
    month: row.month,
    name: row.name,
    payer: row.payer === null ? null : Number(row.payer),
    values: Object.fromEntries(
      [...keys, "cents" as const].map((key) => [key, Number(row[key])]),
    ) as Record<Key | "cents", number>,
  }));
}

/** One of the two page counters, small lines together. */
async function readCounter(
  read: Read,
  table: "analytics_page_views" | "analytics_referrers",
  column: "path" | "domain",
  first: string,
  current: string,
): Promise<{ month: string; site: string; name: string; views: number | null }[]> {
  const rows = await read<{ month: string; site: string; name: string; views: string }>(sql`
    SELECT to_char(c."day", 'YYYY-MM-01') AS "month", t."slug"::text AS "site", c.${sql.identifier(column)} AS "name",
      sum(c."views") AS "views"
    FROM ${sql.identifier(table)} c JOIN "tenants" t ON t."id" = c."tenant_id"
    WHERE to_char(c."day", 'YYYY-MM-01') BETWEEN ${first} AND ${current}
    GROUP BY 1, 2, 3`);
  return [...new Set(rows.map(({ site }) => site))]
    .sort((a, b) => a.localeCompare(b))
    .flatMap((site) =>
      publishCounts(
        rows
          .filter((row) => row.site === site)
          .map(({ month, name, views }) => ({ month, name, values: { views: Number(views) } })),
      ).map(({ month, name, values }) => ({ month, site, name, views: values.views })),
    );
}

/** Events of a month alike in everything that is copied. The session, the seats and the day stay behind. */
type CopiedEvent = {
  readonly month: string;
  readonly site: string;
  readonly event: AnalyticsEventName;
  readonly training: string | null;
  /** The one other property a column needs, as text. */
  readonly payment: string | null;
  readonly reduction: string | null;
  readonly reason: string | null;
  readonly percent: string | null;
  readonly outcome: string | null;
  readonly count: string;
};

const readEvents = (read: Read, first: string, last: string): Promise<CopiedEvent[]> =>
  // Events are dated at noon UTC (`eventDay`): their month in UTC is the right one.
  read(sql`
    SELECT to_char(e."occurred_at" AT TIME ZONE 'UTC', 'YYYY-MM-01') AS "month", s."slug"::text AS "site",
      e."event_name"::text AS "event", t."slug" AS "training", e."properties"->>'payment' AS "payment",
      e."properties"->>'reduction' AS "reduction", e."properties"->>'reason' AS "reason",
      e."properties"->>'percent' AS "percent", e."properties"->>'outcome' AS "outcome", count(*) AS "count"
    FROM "analytics_events" e
    JOIN "tenants" s ON s."id" = e."tenant_id"
    LEFT JOIN "courses" c ON c."id" = (e."properties"->>'course')::integer
    LEFT JOIN ${PUBLISHED} t ON t."id" = coalesce((e."properties"->>'training')::integer, c."training_id")
    WHERE to_char(e."occurred_at" AT TIME ZONE 'UTC', 'YYYY-MM-01') BETWEEN ${first} AND ${last}
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9`);

type Wanted = Partial<Pick<CopiedEvent, "payment" | "reason" | "percent">> & {
  readonly event: AnalyticsEventName;
  readonly reduced?: true;
  readonly outcomes?: readonly string[];
};

/** How many events each column counts, for one event line. */
function countInto<Key extends string>(
  columns: Readonly<Record<Key, Wanted>>,
  line: CopiedEvent,
): Record<Key, number> {
  const matches = ({ event, payment, reason, percent, reduced, outcomes }: Wanted): boolean =>
    line.event === event &&
    (payment === undefined || line.payment === payment) &&
    (reason === undefined || line.reason === reason) &&
    (percent === undefined || line.percent === percent) &&
    (reduced === undefined || (line.reduction !== null && line.reduction !== "none")) &&
    (outcomes === undefined || (line.outcome !== null && outcomes.includes(line.outcome)));
  return Object.fromEntries(
    Object.entries<Wanted>(columns).map(([key, wanted]) => [
      key,
      matches(wanted) ? Number(line.count) : 0,
    ]),
  ) as Record<Key, number>;
}

const SITE_COLUMNS = {
  volunteer_applications: { event: "volunteer_application_received" },
  contact_messages: { event: "contact_message_received" },
  memberships_started: { event: "membership_checkout_started" },
  memberships_paid: { event: "membership_activated" },
  donations_started: { event: "donation_checkout_started" },
  donations_received: { event: "donation_received" },
} as const satisfies Record<string, Wanted>;

const FUNNEL_COLUMNS = {
  forms_opened: { event: "order_form_opened" },
  orders_placed: { event: "order_placed" },
  placed_by_transfer: { event: "order_placed", payment: "transfer" },
  payment_pages_opened: { event: "order_payment_opened" },
  orders_paid: { event: "order_paid" },
  paid_with_reduction: { event: "order_paid", reduced: true },
  cancelled_by_buyer: { event: "order_cancelled", reason: "given_up" },
  cancelled_unpaid: { event: "order_cancelled", reason: "expired" },
  cancelled_with_session: { event: "order_cancelled", reason: "session_cancelled" },
  to_refund: { event: "order_to_refund" },
} as const satisfies Record<string, Wanted>;

const COURSE_COLUMNS = {
  accesses_opened: { event: "course_access_opened" },
  started: { event: "course_started" },
  reached_25: { event: "course_progressed", percent: "25" },
  reached_50: { event: "course_progressed", percent: "50" },
  reached_75: { event: "course_progressed", percent: "75" },
  completed: { event: "course_completed" },
  ended_unfinished: { event: "course_access_ended", outcomes: ["unfinished", "withdrawn"] },
} as const satisfies Record<string, Wanted>;

const isOneOf = (columns: Readonly<Record<string, Wanted>>) => {
  const names = new Set<string>(Object.values(columns).map(({ event }) => event));
  return ({ event }: CopiedEvent): boolean => names.has(event);
};

function siteActivity(events: readonly CopiedEvent[]): CopyRows["site_activity"] {
  const own = events.filter(isOneOf(SITE_COLUMNS));
  // Never small enough to be grouped away: each month and site has its line.
  const totals = new Map<string, { month: string; site: string; values: SiteCounts }>();
  for (const event of own) {
    const key = `${event.month} ${event.site}`;
    const line = totals.get(key) ?? {
      month: event.month,
      site: event.site,
      values: { ...NO_ACTIVITY },
    };
    const counts = countInto(SITE_COLUMNS, event);
    for (const column of Object.keys(counts) as (keyof SiteCounts)[]) {
      line.values[column] += counts[column];
    }
    totals.set(key, line);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, { month, site, values }]) => ({ month, site, ...roundAll(values) }));
}
type SiteCounts = Record<keyof typeof SITE_COLUMNS, number>;
const NO_ACTIVITY: SiteCounts = {
  volunteer_applications: 0,
  contact_messages: 0,
  memberships_started: 0,
  memberships_paid: 0,
  donations_started: 0,
  donations_received: 0,
};

const byTraining = <Key extends string>(
  events: readonly CopiedEvent[],
  columns: Readonly<Record<Key, Wanted>>,
) =>
  publishCounts(
    events.filter(isOneOf(columns)).map((event) => ({
      month: event.month,
      name: event.training,
      values: countInto(columns, event),
    })),
  ).map(({ month, name, values }) => ({ month, training: name, ...values }));

const orderFunnel = (events: readonly CopiedEvent[]): CopyRows["order_funnel"] =>
  byTraining(events, FUNNEL_COLUMNS);

const courseProgress = (events: readonly CopiedEvent[]): CopyRows["course_progress"] =>
  byTraining(events, COURSE_COLUMNS);

/** Sessions and their capacity are on the public site: exact. The people in them are not. */
async function readSessionSeats(
  read: Read,
  finished: (month: Query) => Query,
): Promise<CopyRows["session_seats"]> {
  const rows = await read<
    Record<"month" | "training" | "sessions" | "seats_offered" | "seats_taken", string>
  >(sql`
    SELECT "month", "training", count(*) AS "sessions", sum("capacity") AS "seats_offered", sum("taken") AS "seats_taken"
    FROM (
      SELECT ${parisMonth(sql`s."starts_at"`)} AS "month", coalesce(t."slug", 'autres') AS "training", s."capacity",
        (SELECT count(*) FROM "seat_reservations" r WHERE r."session_id" = s."id" AND r."status" = 'confirmed') AS "taken"
      FROM "public_sessions" s LEFT JOIN ${PUBLISHED} t ON t."id" = s."training_id"
      WHERE s."status" = 'open'
    ) AS "held" WHERE ${finished(sql`"month"`)} GROUP BY 1, 2 ORDER BY 1, 2`);
  return rows.map(({ month, training, sessions, seats_offered, seats_taken }) => ({
    month,
    training,
    sessions: Number(sessions),
    seats_offered: Number(seats_offered),
    seats_taken: roundCount(Number(seats_taken)),
  }));
}

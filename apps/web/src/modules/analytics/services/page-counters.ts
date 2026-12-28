import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import { eventDay, eventRetentionLimit } from "../definitions";

/**
 * The two page counters (ADR-028, Task 5.8b): plain SQL on tables Payload does not know, so that no admin list and no API
 * can ever show them (migration `*_page_counters`). One number per row, never one row per view. Kept apart on purpose:
 * nobody can tell which page a visitor from a given site opened.
 */

/** Different referrer domains kept per site and day: a stranger can invent domains, not fill the table. */
export const MAX_REFERRERS_PER_DAY = 200;
/** Where the other domains of the day are counted. Not a possible domain: it has no dot. */
export const OTHER_REFERRERS = "other";

type SqlClient = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

const client = (payload: Payload): SqlClient =>
  (payload.db as unknown as { drizzle: SqlClient }).drizzle;

/** The day in Paris, as the `date` columns hold it. */
const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** Adds one view. One statement, so simultaneous views never lose one. */
export async function countPageView(
  payload: Payload,
  tenantId: number,
  path: string,
  now: Date,
): Promise<void> {
  await client(payload).execute(sql`
    INSERT INTO "analytics_page_views" ("tenant_id", "day", "path", "views")
    VALUES (${tenantId}, ${isoDay(eventDay(now))}::date, ${path}, 1)
    ON CONFLICT ("tenant_id", "day", "path")
    DO UPDATE SET "views" = "analytics_page_views"."views" + 1`);
}

/**
 * Adds one visit from a domain. Past the daily limit, a new domain counts as `OTHER_REFERRERS`; simultaneous new domains
 * may go over by a few, which is harmless.
 */
export async function countReferrer(
  payload: Payload,
  tenantId: number,
  domain: string,
  now: Date,
  limit: number = MAX_REFERRERS_PER_DAY,
): Promise<void> {
  const day = isoDay(eventDay(now));
  await client(payload).execute(sql`
    INSERT INTO "analytics_referrers" ("tenant_id", "day", "domain", "views")
    SELECT ${tenantId}::integer, ${day}::date,
      CASE WHEN "known"."listed" OR "known"."total" < ${limit}::integer
        THEN ${domain}::text ELSE ${OTHER_REFERRERS}::text END,
      1
    FROM (
      SELECT count(*) AS "total", coalesce(bool_or("domain" = ${domain}::text), false) AS "listed"
      FROM "analytics_referrers"
      WHERE "tenant_id" = ${tenantId}::integer AND "day" = ${day}::date
        AND "domain" <> ${OTHER_REFERRERS}::text
    ) AS "known"
    ON CONFLICT ("tenant_id", "day", "domain")
    DO UPDATE SET "views" = "analytics_referrers"."views" + 1`);
}

/** Deletes the numbers past their retention, on every site (worker, daily). Returns how many rows went. */
export async function deleteOldPageCounters(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const limit = isoDay(eventRetentionLimit(now));
  const views = await client(payload).execute(
    sql`DELETE FROM "analytics_page_views" WHERE "day" < ${limit}::date RETURNING 1`,
  );
  const referrers = await client(payload).execute(
    sql`DELETE FROM "analytics_referrers" WHERE "day" < ${limit}::date RETURNING 1`,
  );
  return views.rows.length + referrers.rows.length;
}

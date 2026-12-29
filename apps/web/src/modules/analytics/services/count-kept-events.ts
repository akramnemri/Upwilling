import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import type { AnalyticsEventName } from "../definitions";
import { reportMonths } from "../report";
import type { CountedEvents } from "./count-events";
import { sqlClient } from "./sql-client";

/**
 * One site's events of all the months still kept, added up by the database (Task 9.1). For a report whose caller has checked that
 * the reader may see this site: the collection's access is not applied here.
 */
export async function countKeptEvents(
  payload: Payload,
  tenantId: number,
  names: readonly AnalyticsEventName[],
  now: Date = new Date(),
): Promise<CountedEvents[]> {
  const first = `${reportMonths(now).at(-1) ?? ""}-01`;
  const wanted = sql.join(
    names.map((name) => sql`${name}`),
    sql`, `,
  );
  const { rows } = await sqlClient(payload).execute(sql`
    SELECT "event_name" AS "name", "properties", count(*) AS "count" FROM "analytics_events"
    WHERE "tenant_id" = ${tenantId} AND "event_name" IN (${wanted}) AND "occurred_at" >= ${first}::date
    GROUP BY "event_name", "properties"`);
  return (rows as { name: AnalyticsEventName; properties: object | null; count: string }[]).map(
    ({ name, properties, count }) => ({
      name,
      properties: { ...properties },
      count: Number(count),
    }),
  );
}

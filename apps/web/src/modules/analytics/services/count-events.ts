import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import type { AnalyticsEventName } from "../definitions";
import { sqlClient } from "./sql-client";

/** How many events of a month have the same name and the same properties. */
export type CountedEvents = {
  readonly name: AnalyticsEventName;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly count: number;
};

/**
 * One site's events of a month (`2027-06`), added up by the database. For a report whose caller has checked that the reader
 * may see this site: the collection's access is not applied here.
 */
export async function countEvents(
  payload: Payload,
  tenantId: number,
  month: string,
  names: readonly AnalyticsEventName[],
): Promise<CountedEvents[]> {
  const first = `${month}-01`;
  const wanted = sql.join(
    names.map((name) => sql`${name}`),
    sql`, `,
  );
  // Every event is dated at noon UTC (`eventDay`): the time zone of the connection cannot move it to another month.
  const { rows } = await sqlClient(payload).execute(sql`
    SELECT "event_name" AS "name", "properties", count(*) AS "count" FROM "analytics_events"
    WHERE "tenant_id" = ${tenantId} AND "event_name" IN (${wanted})
      AND "occurred_at" >= ${first}::date AND "occurred_at" < ${first}::date + interval '1 month'
    GROUP BY "event_name", "properties"`);
  return (
    rows as {
      name: AnalyticsEventName;
      properties: Record<string, unknown> | null;
      count: string;
    }[]
  ).map(({ name, properties, count }) => ({
    name,
    properties: properties ?? {},
    count: Number(count),
  }));
}

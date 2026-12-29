import { sql } from "@payloadcms/db-postgres";
import type { PayloadRequest } from "payload";

import { normalizeError } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import type { SiteSetting } from "../../../payload-types";
import { featuresFromSettings, type TenantSlug } from "../../core";
// Not through core/server: the payment job records events, so this file is part of Payload's configuration and of the
// worker, where the pages' components and Next.js have no place.
import { findTenantId } from "../../core/tenancy/tenant-records";
import {
  ANALYTICS_EVENTS,
  type AnalyticsEvent,
  eventDay,
  keepAllowedProperties,
} from "../definitions";

/**
 * The event, or how to work it out when that needs the database: done only if the site measures, and inside the savepoint, so
 * that a failure there costs the event alone. Use the database adapter (`req.payload.db`) in it: see `insertIfMeasured`.
 */
export type EventSource = AnalyticsEvent | (() => Promise<AnalyticsEvent>);

/** Several events of one change, or none, and the day that dates them. */
export type DatedEvents = { readonly events: readonly AnalyticsEvent[]; readonly day: Date };

type Transaction = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> };

/** The open transaction of `req`, or undefined when the caller has none. */
async function transactionOf(req: PayloadRequest): Promise<Transaction | undefined> {
  const id = await req.transactionID;
  const { sessions } = req.payload.db as unknown as {
    sessions?: Record<string, { db: Transaction } | undefined>;
  };
  return id === undefined ? undefined : sessions?.[String(id)]?.db;
}

/**
 * Records one business event of a site, if that site's « Mesure d'audience » switch is on (ADR-028, Task 5.8a). System
 * write: nobody may create events through access control.
 *
 * Give it the `req` of the change it counts: both are then committed together or not at all, so a retried webhook or
 * form cannot count twice. The event is worth less than the change, so its own failure is logged and forgotten: a
 * savepoint undoes the event alone. Await it before anything else that uses the same `req`.
 */
export async function recordEvent(
  req: PayloadRequest,
  tenant: TenantSlug,
  source: EventSource,
  now: Date = new Date(),
): Promise<void> {
  const work = typeof source === "function" ? source : () => Promise.resolve(source);
  await recordEvents(
    req,
    tenant,
    async () => ({ events: [await work()], day: now }),
    typeof source === "function" ? undefined : source.name,
  );
}

/** The same for the events, none or several, that `source` works out with their day (Task 9.1). */
export async function recordEvents(
  req: PayloadRequest,
  tenant: TenantSlug,
  source: () => Promise<DatedEvents>,
  label = "not worked out",
): Promise<void> {
  const transaction = await transactionOf(req);
  await transaction?.execute(sql`SAVEPOINT "analytics_event"`);
  try {
    await insertIfMeasured(req, tenant, source);
  } catch (error) {
    // Not caught when it fails: the transaction is then lost, and the caller must not believe its change was saved.
    await transaction?.execute(sql`ROLLBACK TO SAVEPOINT "analytics_event"`);
    getLogger().warn(
      {
        operation: "analytics.record",
        tenant,
        event: label,
        err: normalizeError(error),
      },
      "analytics event not recorded",
    );
  }
}

/**
 * Talks to the database adapter, not to `payload.find` and `payload.create`: when those fail, they roll back the whole
 * transaction of `req`, savepoint or not.
 */
async function insertIfMeasured(
  req: PayloadRequest,
  tenant: TenantSlug,
  source: () => Promise<DatedEvents>,
): Promise<void> {
  const { db } = req.payload;
  const tenantId = await findTenantId(tenant);
  // Read on the caller's connection: a second one per request could exhaust the pool under load.
  const settings = await db.findOne<SiteSetting>({
    collection: "site-settings",
    where: { tenant: { equals: tenantId } },
    select: { features: true },
    req,
  });
  if (!featuresFromSettings(settings?.features).audienceMeasurement) {
    return;
  }
  const { events, day } = await source();
  for (const event of events) {
    await db.create({
      collection: "analytics-events",
      data: {
        tenant: tenantId,
        eventName: event.name,
        occurredAt: eventDay(day).toISOString(),
        properties: keepAllowedProperties(
          ANALYTICS_EVENTS[event.name].properties,
          "properties" in event ? event.properties : {},
        ),
      },
      req,
    });
  }
}

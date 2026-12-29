import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import type { User } from "../../src/payload-types";

/** Shared by the integration tests: who acts, and the ids the seed gave to the two sites. */
export type Site = "upwilling" | "careerboost";
export type ActingUser = User & { collection: "users" };

/** The account with this address, as Payload's `req.user`. */
export async function findActingUser(payload: Payload, email: string): Promise<ActingUser> {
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

/** Fills the ids of each site's tenant and settings documents. */
export async function loadSiteIds(
  payload: Payload,
  tenantId: Record<Site, number>,
  settingsId: Record<Site, number>,
): Promise<void> {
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
}

/**
 * Empties the register of invoices between two tests, so that their orders can go too. Only the table's owner can lift its
 * protection (ADR-037): the application never does.
 */
export async function deleteInvoices(payload: Payload): Promise<void> {
  const { drizzle } = payload.db as unknown as {
    drizzle: { execute: (query: unknown) => Promise<unknown> };
  };
  await drizzle.execute(sql`ALTER TABLE "invoices" DISABLE TRIGGER USER`);
  await drizzle.execute(sql`DELETE FROM "invoices"`);
  await drizzle.execute(sql`ALTER TABLE "invoices" ENABLE TRIGGER USER`);
}

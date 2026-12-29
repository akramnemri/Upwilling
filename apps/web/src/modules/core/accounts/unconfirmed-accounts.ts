import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import { MAX_ERASED_PER_RUN, RETENTION_DAYS } from "../retention";

type SqlClient = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Worker, daily: deletes the accounts whose email address was never confirmed (Task 9.1, DA-09). Nobody could log in with them, so
 * they hold an address and a password's fingerprint for nothing, perhaps typed by somebody else; signing up again makes a new one.
 * Accounts with a role or a site are left alone, whatever their state. One statement, which looks again at each account it deletes:
 * one confirmed at that very moment stays. Returns how many went.
 */
export async function eraseUnconfirmedAccounts(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const before = new Date(now.getTime() - RETENTION_DAYS.unconfirmedAccounts * DAY_MS);
  const { drizzle } = payload.db as unknown as { drizzle: SqlClient };
  const { rows } = await drizzle.execute(sql`
    DELETE FROM "users" WHERE "_verified" IS NOT TRUE AND "id" IN (
      SELECT "id" FROM "users"
      WHERE "_verified" IS NOT TRUE AND "created_at" < ${before.toISOString()}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM "users_roles" WHERE "users_roles"."parent_id" = "users"."id")
        AND NOT EXISTS (SELECT 1 FROM "users_tenants" WHERE "users_tenants"."_parent_id" = "users"."id")
      ORDER BY "id" LIMIT ${MAX_ERASED_PER_RUN})
    RETURNING 1`);
  return rows.length;
}

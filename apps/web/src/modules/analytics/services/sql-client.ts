import type { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

type SqlClient = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** Direct access to the database, for the counters' tables, which Payload does not know. */
export const sqlClient = (payload: Payload): SqlClient =>
  (payload.db as unknown as { drizzle: SqlClient }).drizzle;

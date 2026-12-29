import type { Payload } from "payload";

import { getEnv } from "../../../lib/env";
import { readSource } from "./source";
import { columnsOf, COPY_SCHEMA, COPY_TABLE_NAMES, COPY_TABLES, type CopyTable } from "./tables";

/** The client Payload's adapter already uses: no second copy of the driver, and no dependency of ours. */
type TargetClient = {
  connect: () => Promise<void>;
  query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }>;
  end: () => Promise<void>;
  on: (event: "error", listener: () => void) => void;
};
type Driver = { Client: new (config: Record<string, unknown>) => TargetClient };

/** Any number, the same for every copy: two workers never write at the same moment. */
const COPY_LOCK = 920_207;

const quoted = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const literal = (text: string): string => `'${text.replaceAll("'", "''")}'`;
const target = (table: string): string => `${quoted(COPY_SCHEMA)}.${quoted(table)}`;

/** The address of the analytics database with its password, or null when there is none: then nothing is copied. */
export function analyticsDatabaseUrl(
  env: Pick<ReturnType<typeof getEnv>, "ANALYTICS_DATABASE_URL" | "ANALYTICS_DATABASE_PASSWORD">,
): string | null {
  if (env.ANALYTICS_DATABASE_URL === undefined) {
    return null;
  }
  const url = new URL(env.ANALYTICS_DATABASE_URL);
  if (env.ANALYTICS_DATABASE_PASSWORD !== undefined) {
    url.password = encodeURIComponent(env.ANALYTICS_DATABASE_PASSWORD);
  }
  if (url.password === "") {
    // The driver would try PGPASSWORD, the one of the application's own database.
    throw new Error("the analytics database has an address but no password");
  }
  return url.href;
}

/**
 * Replaces the whole content of the analytics database (Task 9.2, DA-07, ADR-044), in one transaction: a reader sees the former copy
 * or the new one, never a part. What is gone from the application is gone from here. Throws when that database cannot be written; the
 * worker logs it and tries again later. Returns the number of lines, 0 when switched off.
 */
export async function copyForAnalysts(
  payload: Payload,
  {
    now = new Date(),
    url = analyticsDatabaseUrl(getEnv()),
  }: { now?: Date; url?: string | null } = {},
): Promise<number> {
  if (url === null) {
    return 0;
  }
  const { pg } = payload.db as unknown as { pg: Driver };
  const client = new pg.Client({
    connectionString: url,
    application_name: "upwilling-analytics-copy",
    connectionTimeoutMillis: 5000,
    // The worker's heartbeat waits for this: nothing may hang.
    query_timeout: 25_000,
    statement_timeout: 20_000,
    lock_timeout: 10_000,
  });
  // A connection lost between two queries is reported by the next one; without a listener it would end the process.
  client.on("error", () => undefined);
  try {
    await client.connect();
    const rows = await readSource(payload, now);
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [COPY_LOCK]);
    await prepareTables(client);
    let written = 0;
    for (const table of COPY_TABLE_NAMES) {
      // Not TRUNCATE: a reader whose snapshot is older would find the table empty (PostgreSQL 18, "13.6 Caveats").
      await client.query(`DELETE FROM ${target(table)}`);
      const columns = columnsOf(table)
        .map(([name]) => quoted(name))
        .join(", ");
      // The columns come from the list: a value with another name goes nowhere.
      await client.query(
        `INSERT INTO ${target(table)} (${columns})
         SELECT ${columns} FROM jsonb_populate_recordset(NULL::${target(table)}, $1::jsonb)`,
        [JSON.stringify(rows[table])],
      );
      written += rows[table].length;
    }
    await client.query("COMMIT");
    return written;
  } finally {
    // Closing the connection cancels a transaction that was not committed.
    await client.end().catch(() => undefined);
  }
}

const structureOf = (table: CopyTable): string =>
  columnsOf(table)
    .map(([name, { type }]) => `${name} ${type}`)
    .join(", ");

/** Makes the tables what the list says: any other table or column goes, even one of an older version of the list. */
async function prepareTables(client: TargetClient): Promise<void> {
  const { rows } = await client.query(
    `SELECT c.relname AS "table",
       string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attnum) AS "structure"
     FROM pg_class c
     LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     WHERE c.relnamespace = to_regnamespace($1) AND c.relkind = 'r' GROUP BY c.relname`,
    [COPY_SCHEMA],
  );
  const existing = new Map(
    (rows as { table: string; structure: string | null }[]).map(({ table, structure }) => [
      table,
      structure,
    ]),
  );
  const wanted = new Map<string, string>(COPY_TABLE_NAMES.map((name) => [name, structureOf(name)]));
  for (const [table, structure] of existing) {
    if (wanted.get(table) !== structure) {
      await client.query(`DROP TABLE ${target(table)}`);
      existing.delete(table);
    }
  }
  for (const table of COPY_TABLE_NAMES) {
    const columns = columnsOf(table);
    if (!existing.has(table)) {
      const definition = columns.map(([name, { type }]) => `${quoted(name)} ${type}`).join(", ");
      await client.query(`CREATE TABLE ${target(table)} (${definition})`);
    }
    const comments = [
      `COMMENT ON TABLE ${target(table)} IS ${literal(COPY_TABLES[table].description)}`,
      ...columns.map(
        ([name, { description }]) =>
          `COMMENT ON COLUMN ${target(table)}.${quoted(name)} IS ${literal(description)}`,
      ),
    ];
    await client.query(comments.join(";\n"));
  }
}

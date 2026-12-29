import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import type { Payload } from "payload";

/**
 * A real analytics database next to the test one, made by the servers' own SQL (`db-setup` in infra/server/compose.base.yaml), under
 * other names: roles belong to the whole PostgreSQL server, which a developer's computer shares between databases.
 */

type Client = {
  connect: () => Promise<void>;
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  end: () => Promise<void>;
};
export type ConnectedClient = Client;

const DATABASE = "test_analytics";
export const WRITER = "test_analytics_writer";
export const READER = "test_analytics_reader";

const COMPOSE = new URL("../../../../infra/server/compose.base.yaml", import.meta.url);

/** One statement or psql command per line, as the block is written. */
function setupLines(): string[] {
  const block = /<<'ANALYTICS_SQL'\n([\s\S]*?)\n *ANALYTICS_SQL\n/.exec(
    readFileSync(COMPOSE, "utf8"),
  )?.[1];
  if (block === undefined) {
    throw new Error("no ANALYTICS_SQL block in compose.base.yaml");
  }
  return block
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("--"))
    .map((line) =>
      line
        .replace(/\banalytics(_writer|_reader)?\b/g, "test_$&")
        // Only the databases of this test: the server may hold others.
        .replace("datname <> 'template0'", `datname IN (current_database(), '${DATABASE}')`),
    );
}

export async function connect(payload: Payload, url: string): Promise<Client> {
  const { pg } = payload.db as unknown as {
    pg: { Client: new (config: { connectionString: string }) => Client };
  };
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}

/** The application's test address, as somebody else or on another database. */
function addressOf(change: { role?: string; password?: string; database?: string }): string {
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.username = change.role ?? url.username;
  url.password = change.password ?? url.password;
  url.pathname = change.database ?? url.pathname;
  return url.href;
}

export async function createAnalyticsDatabase(
  payload: Payload,
  { withReader = true }: { withReader?: boolean } = {},
) {
  const passwords: Record<string, string> = {
    writer_password: randomBytes(16).toString("hex"),
    reader_password: withReader ? randomBytes(16).toString("hex") : "",
  };
  let client = await connect(payload, addressOf({}));
  try {
    for (const line of setupLines()) {
      if (line.startsWith("\\connect")) {
        await client.end();
        client = await connect(payload, addressOf({ database: DATABASE }));
        continue;
      }
      const text = line.replace(/:'(\w+)'/g, (_, name: string) => `'${passwords[name] ?? ""}'`);
      if (text.endsWith("\\gexec")) {
        const { rows } = await client.query(text.slice(0, -"\\gexec".length));
        for (const row of rows) {
          await client.query(String(Object.values(row)[0]));
        }
      } else {
        await client.query(text);
      }
    }
  } finally {
    await client.end();
  }
  const as = (role: string, password = "") => ({
    analytics: addressOf({ role, password, database: DATABASE }),
    application: addressOf({ role, password }),
  });
  return {
    writer: as(WRITER, passwords.writer_password),
    reader: as(READER, passwords.reader_password),
    /** As the server's superuser. */
    owner: addressOf({ database: DATABASE }),
    application: addressOf({}),
  };
}

export async function dropAnalyticsDatabase(payload: Payload): Promise<void> {
  const client = await connect(payload, addressOf({}));
  try {
    await client.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    await client.query(`DROP ROLE IF EXISTS ${WRITER}`);
    await client.query(`DROP ROLE IF EXISTS ${READER}`);
  } finally {
    await client.end();
  }
}

import type { sql } from "@payloadcms/db-postgres";
import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from "payload";

type SqlClient = { execute: (query: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/**
 * Runs `work` in its own database transaction: all of it is saved, or none. Pass the given `req` to every Payload
 * call inside, otherwise that call runs outside the transaction.
 */
export async function inTransaction<T>(
  payload: Payload,
  work: (req: PayloadRequest) => Promise<T>,
): Promise<T> {
  const req = await createLocalReq({}, payload);
  if (!(await initTransaction(req))) {
    throw new Error("could not start a database transaction");
  }
  try {
    const result = await work(req);
    await commitTransaction(req);
    return result;
  } catch (error) {
    await killTransaction(req);
    throw error;
  }
}

/** Raw SQL on the transaction's own connection, for row locks and the invoice counter. */
export async function transactionSql(
  req: PayloadRequest,
  query: ReturnType<typeof sql>,
): Promise<unknown[]> {
  const id = await req.transactionID;
  const { sessions } = req.payload.db as unknown as { sessions: Record<string, { db: SqlClient }> };
  const session = id === undefined ? undefined : sessions[String(id)];
  if (session === undefined) {
    throw new Error("transactionSql needs an open transaction");
  }
  return (await session.db.execute(query)).rows;
}

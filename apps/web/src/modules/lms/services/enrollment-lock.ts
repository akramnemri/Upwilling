import { sql } from "@payloadcms/db-postgres";
import type { PayloadRequest } from "payload";

import type { Enrollment } from "../../../payload-types";
import { transactionSql } from "../../commerce/server";

/**
 * Every change of an enrollment locks its row first, then reads it again: opening an access, withdrawing it and extending it may
 * happen at the same moment. Needs a transaction. Where an account is locked too, it comes first (claim-enrollment.ts).
 */
export async function lockEnrollment(req: PayloadRequest, id: number): Promise<Enrollment | null> {
  await transactionSql(req, sql`SELECT "id" FROM "enrollments" WHERE "id" = ${id} FOR UPDATE`);
  return req.payload.findByID({
    collection: "enrollments",
    id,
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
    req,
  });
}

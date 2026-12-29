import { sql } from "@payloadcms/db-postgres";
import type { Payload } from "payload";

import { inTransaction, transactionSql } from "../../commerce/server";
import { MAX_ERASED_PER_RUN, monthsAgo, RETENTION_MONTHS } from "../../core/retention";

/**
 * Daily, once the PO confirms the period (`WAITING_STEPS`, jobs/daily-steps.ts): forgets who asked for a seat and never had it (waiting list, given up, not paid), a year after the session ended
 * (Task 9.1, DA-09). The reservation stays without anybody, as when an account is deleted. Confirmed seats are not touched: they
 * belong to the training file, and how long to keep it is a question for the PO; nor are a company's seats, which name nobody.
 * Returns how many.
 */
export async function detachOldReservations(
  payload: Payload,
  now: Date = new Date(),
): Promise<number> {
  const before = monthsAgo(now, RETENTION_MONTHS.unusedReservations).toISOString();
  const rows = await inTransaction(payload, (req) =>
    transactionSql(
      req,
      sql`UPDATE "seat_reservations" SET "participant_id" = NULL WHERE "id" IN (
            SELECT "seat_reservations"."id" FROM "seat_reservations"
            JOIN "public_sessions" ON "public_sessions"."id" = "seat_reservations"."session_id"
            WHERE "seat_reservations"."participant_id" IS NOT NULL
              AND "seat_reservations"."company_order_id" IS NULL
              AND "seat_reservations"."status" IN ('waitlisted', 'released', 'expired')
              AND "public_sessions"."ends_at" < ${before}::timestamptz
            ORDER BY "seat_reservations"."id" LIMIT ${MAX_ERASED_PER_RUN})
          RETURNING 1`,
    ),
  );
  return rows.length;
}

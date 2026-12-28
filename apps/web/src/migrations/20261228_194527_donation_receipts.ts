/**
 * Receipts for donations (Task 5.6 part B, CB-04) and the two membership events (Task 5.8c). Going back refuses while a
 * donation has a receipt: an issued receipt is never deleted (ADR-030). It deletes the counted membership events.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_receipts_kind" ADD VALUE 'donation';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'membership_checkout_started' BEFORE 'donation_checkout_started';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'membership_activated' BEFORE 'donation_checkout_started';`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "receipts" WHERE "kind"::text = 'donation') THEN
      RAISE EXCEPTION 'receipts of donations exist: restore a backup instead of going down';
    END IF;
  END $$;
  DELETE FROM "analytics_events" WHERE "event_name"::text IN ('membership_checkout_started', 'membership_activated');
   ALTER TABLE "receipts" ALTER COLUMN "kind" SET DATA TYPE text;
  DROP TYPE "public"."enum_receipts_kind";
  CREATE TYPE "public"."enum_receipts_kind" AS ENUM('membership');
  ALTER TABLE "receipts" ALTER COLUMN "kind" SET DATA TYPE "public"."enum_receipts_kind" USING "kind"::"public"."enum_receipts_kind";
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE text;
  DROP TYPE "public"."enum_analytics_events_event_name";
  CREATE TYPE "public"."enum_analytics_events_event_name" AS ENUM('volunteer_application_received', 'contact_message_received', 'donation_checkout_started', 'donation_received');
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE "public"."enum_analytics_events_event_name" USING "event_name"::"public"."enum_analytics_events_event_name";`);
}

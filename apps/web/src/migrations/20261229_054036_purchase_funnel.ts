/**
 * Purchase funnel (Task 7.5, ADR-040): six more names of counted events, nothing else. `down` deletes the events with these
 * names, which the older list cannot hold.
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'order_form_opened';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'order_placed';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'order_payment_opened';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'order_paid';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'order_cancelled';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'order_to_refund';`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DELETE FROM "analytics_events" WHERE "event_name"::text LIKE 'order%';
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE text;
  DROP TYPE "public"."enum_analytics_events_event_name";
  CREATE TYPE "public"."enum_analytics_events_event_name" AS ENUM('volunteer_application_received', 'contact_message_received', 'membership_checkout_started', 'membership_activated', 'donation_checkout_started', 'donation_received');
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE "public"."enum_analytics_events_event_name" USING "event_name"::"public"."enum_analytics_events_event_name";`);
}

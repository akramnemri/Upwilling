/**
 * One-time donations of the association (Task 5.6; CB-04), their two audience events, and the « Dons ouverts » switch.
 * A new, empty table; the switch is off on every existing settings document. Going back deletes the donations (their
 * orders stay) and the counted donation events, which the older list of events cannot hold.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_donations_status" AS ENUM('pending_payment', 'received', 'cancelled');
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'donation_checkout_started';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'donation_received';
  CREATE TABLE "donations" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"status" "enum_donations_status" NOT NULL,
  	"amount_cents" numeric NOT NULL,
  	"paid_at" timestamp(3) with time zone,
  	"order_reference" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "site_settings" ADD COLUMN "features_donations" boolean DEFAULT false;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "donations_id" integer;
  ALTER TABLE "donations" ADD CONSTRAINT "donations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "donations_tenant_idx" ON "donations" USING btree ("tenant_id");
  CREATE INDEX "donations_status_idx" ON "donations" USING btree ("status");
  CREATE UNIQUE INDEX "donations_order_reference_idx" ON "donations" USING btree ("order_reference");
  CREATE INDEX "donations_updated_at_idx" ON "donations" USING btree ("updated_at");
  CREATE INDEX "donations_created_at_idx" ON "donations" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_donations_fk" FOREIGN KEY ("donations_id") REFERENCES "public"."donations"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_donations_id_idx" ON "payload_locked_documents_rels" USING btree ("donations_id");

  -- Written by hand: the last guard if a bug ever gets past the application.
  ALTER TABLE "donations" ADD CONSTRAINT "donations_amount_check" CHECK ("amount_cents" > 0);
  ALTER TABLE "donations" ADD CONSTRAINT "donations_paid_check"
    CHECK (("status" = 'received') = ("paid_at" IS NOT NULL));`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "donations" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "donations" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_donations_fk";
  
  DELETE FROM "analytics_events" WHERE "event_name" IN ('donation_checkout_started', 'donation_received');
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE text;
  DROP TYPE "public"."enum_analytics_events_event_name";
  CREATE TYPE "public"."enum_analytics_events_event_name" AS ENUM('volunteer_application_received', 'contact_message_received');
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE "public"."enum_analytics_events_event_name" USING "event_name"::"public"."enum_analytics_events_event_name";
  DROP INDEX "payload_locked_documents_rels_donations_id_idx";
  ALTER TABLE "site_settings" DROP COLUMN "features_donations";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "donations_id";
  DROP TYPE "public"."enum_donations_status";`);
}

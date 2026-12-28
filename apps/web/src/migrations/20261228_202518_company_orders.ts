/**
 * Company orders (Task 7.1, AC-03): seats of a public session paid by card. The unique index and the checks at the end of
 * `up` are written by hand. Going back refuses while an order was paid, and deletes the others with their seats.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_company_orders_status" AS ENUM('pending_payment', 'confirmed', 'to_refund', 'cancelled');
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'companyOrderNotice' BEFORE 'issueReceipt';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'companyOrderNotice' BEFORE 'issueReceipt';
  CREATE TABLE "company_orders_participants" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"email" varchar NOT NULL
  );
  
  CREATE TABLE "company_orders" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"status" "enum_company_orders_status" NOT NULL,
  	"session_id" integer NOT NULL,
  	"training_title" varchar NOT NULL,
  	"seats" numeric NOT NULL,
  	"unit_price_cents" numeric NOT NULL,
  	"total_cents" numeric NOT NULL,
  	"vat_note" varchar NOT NULL,
  	"paid_at" timestamp(3) with time zone,
  	"company_name" varchar,
  	"siren" varchar,
  	"billing_address" varchar,
  	"contact_name" varchar,
  	"buyer_id" integer,
  	"order_reference" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "site_settings" ADD COLUMN "features_company_orders" boolean DEFAULT false;
  ALTER TABLE "seat_reservations" ADD COLUMN "company_order_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "company_orders_id" integer;
  ALTER TABLE "company_orders_participants" ADD CONSTRAINT "company_orders_participants_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."company_orders"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_session_id_public_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."public_sessions"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_buyer_id_users_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "company_orders_participants_order_idx" ON "company_orders_participants" USING btree ("_order");
  CREATE INDEX "company_orders_participants_parent_id_idx" ON "company_orders_participants" USING btree ("_parent_id");
  CREATE INDEX "company_orders_tenant_idx" ON "company_orders" USING btree ("tenant_id");
  CREATE INDEX "company_orders_status_idx" ON "company_orders" USING btree ("status");
  CREATE INDEX "company_orders_session_idx" ON "company_orders" USING btree ("session_id");
  CREATE INDEX "company_orders_buyer_idx" ON "company_orders" USING btree ("buyer_id");
  CREATE UNIQUE INDEX "company_orders_order_reference_idx" ON "company_orders" USING btree ("order_reference");
  CREATE INDEX "company_orders_updated_at_idx" ON "company_orders" USING btree ("updated_at");
  CREATE INDEX "company_orders_created_at_idx" ON "company_orders" USING btree ("created_at");
  ALTER TABLE "seat_reservations" ADD CONSTRAINT "seat_reservations_company_order_id_company_orders_id_fk" FOREIGN KEY ("company_order_id") REFERENCES "public"."company_orders"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_company_orders_fk" FOREIGN KEY ("company_orders_id") REFERENCES "public"."company_orders"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "seat_reservations_company_order_idx" ON "seat_reservations" USING btree ("company_order_id");
  CREATE INDEX "payload_locked_documents_rels_company_orders_id_idx" ON "payload_locked_documents_rels" USING btree ("company_orders_id");

  -- One unpaid order per buyer and session: a double click opens one payment page.
  CREATE UNIQUE INDEX "company_orders_one_pending_idx" ON "company_orders" USING btree ("session_id", "buyer_id")
    WHERE "status" = 'pending_payment';
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_paid_check"
    CHECK (("status" IN ('confirmed', 'to_refund')) = ("paid_at" IS NOT NULL));
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_amount_check"
    CHECK ("seats" >= 1 AND "unit_price_cents" > 0 AND "total_cents" = "seats" * "unit_price_cents");
  -- A seat belongs to a person's account or to a company's order, never both.
  ALTER TABLE "seat_reservations" ADD CONSTRAINT "seat_reservations_owner_check"
    CHECK ("participant_id" IS NULL OR "company_order_id" IS NULL);`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "company_orders" WHERE "paid_at" IS NOT NULL) THEN
      RAISE EXCEPTION 'paid company orders exist: restore a backup instead of going down';
    END IF;
  END $$;
  DELETE FROM "payload_jobs" WHERE "task_slug"::text = 'companyOrderNotice';
  DELETE FROM "payload_jobs_log" WHERE "task_slug"::text = 'companyOrderNotice';
  DELETE FROM "seat_reservations" WHERE "company_order_id" IS NOT NULL;
  ALTER TABLE "seat_reservations" DROP CONSTRAINT "seat_reservations_owner_check";
  -- Before the tables: dropping them with CASCADE removes these too, and a second time fails.
  ALTER TABLE "seat_reservations" DROP CONSTRAINT "seat_reservations_company_order_id_company_orders_id_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_company_orders_fk";
  ALTER TABLE "company_orders_participants" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "company_orders" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "company_orders_participants" CASCADE;
  DROP TABLE "company_orders" CASCADE;
  
  
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "seat_reservations_company_order_idx";
  DROP INDEX "payload_locked_documents_rels_company_orders_id_idx";
  ALTER TABLE "site_settings" DROP COLUMN "features_company_orders";
  ALTER TABLE "seat_reservations" DROP COLUMN "company_order_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "company_orders_id";
  DROP TYPE "public"."enum_company_orders_status";`);
}

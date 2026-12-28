import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

/**
 * Task 5.5 PR B (ADR-030): receipts of paid orders. `down` deletes every receipt issued, numbers included: after the first
 * real payment, restore a backup instead of going down.
 */
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_receipts_kind" AS ENUM('membership');
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'issueReceipt';
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'receiptEmail';
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'refundNotice';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'issueReceipt';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'receiptEmail';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'refundNotice';
  CREATE TABLE "receipts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"number" varchar NOT NULL,
  	"payer_name" varchar NOT NULL,
  	"issued_at" timestamp(3) with time zone NOT NULL,
  	"emailed_at" timestamp(3) with time zone,
  	"kind" "enum_receipts_kind" NOT NULL,
  	"order_id" integer NOT NULL,
  	"account_id" integer,
  	"year" numeric NOT NULL,
  	"sequence" numeric NOT NULL,
  	"content" jsonb NOT NULL,
  	"pdf" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "receipts_id" integer;
  ALTER TABLE "receipts" ADD CONSTRAINT "receipts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "receipts" ADD CONSTRAINT "receipts_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "receipts" ADD CONSTRAINT "receipts_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "receipts_tenant_idx" ON "receipts" USING btree ("tenant_id");
  CREATE UNIQUE INDEX "receipts_number_idx" ON "receipts" USING btree ("number");
  CREATE INDEX "receipts_emailed_at_idx" ON "receipts" USING btree ("emailed_at");
  CREATE UNIQUE INDEX "receipts_order_idx" ON "receipts" USING btree ("order_id");
  -- Written by hand (Payload cannot declare them): the numbers of a year, once each, starting at 1 (ADR-030).
  CREATE UNIQUE INDEX "receipts_tenant_year_sequence_idx" ON "receipts" ("tenant_id", "year", "sequence");
  ALTER TABLE "receipts" ADD CONSTRAINT "receipts_sequence_positive" CHECK ("sequence" >= 1);
  CREATE INDEX "receipts_account_idx" ON "receipts" USING btree ("account_id");
  CREATE INDEX "receipts_year_idx" ON "receipts" USING btree ("year");
  CREATE INDEX "receipts_updated_at_idx" ON "receipts" USING btree ("updated_at");
  CREATE INDEX "receipts_created_at_idx" ON "receipts" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_receipts_fk" FOREIGN KEY ("receipts_id") REFERENCES "public"."receipts"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_receipts_id_idx" ON "payload_locked_documents_rels" USING btree ("receipts_id");`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "receipts" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "receipts" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_receipts_fk";
  
  -- Written by hand: the older version knows nothing of these jobs, and their names would stop the change of type.
  DELETE FROM "payload_jobs" WHERE "task_slug" IN ('issueReceipt', 'receiptEmail', 'refundNotice');
  DELETE FROM "payload_jobs_log" WHERE "task_slug" IN ('issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "payload_locked_documents_rels_receipts_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "receipts_id";
  DROP TYPE "public"."enum_receipts_kind";`);
}

/**
 * Invoices and credit notes (Task 7.4, AC-09, ADR-037). The part of `up` that starts at « Written by hand » is what protects
 * them: keep it when this file is made again. Going back refuses while a real document exists, and deletes the specimens.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_invoices_kind" AS ENUM('invoice', 'credit_note');
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'companyInvoice' BEFORE 'courseInvitation';
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'companyInvoiceEmail' BEFORE 'courseInvitation';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'companyInvoice' BEFORE 'courseInvitation';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'companyInvoiceEmail' BEFORE 'courseInvitation';
  CREATE TABLE "invoices" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"number" varchar NOT NULL,
  	"kind" "enum_invoices_kind" NOT NULL,
  	"customer_name" varchar NOT NULL,
  	"total_cents" numeric NOT NULL,
  	"issued_on" timestamp(3) with time zone NOT NULL,
  	"due_on" timestamp(3) with time zone,
  	"paid_on" timestamp(3) with time zone,
  	"emailed_at" timestamp(3) with time zone,
  	"corrects_id" integer,
  	"order_id" integer NOT NULL,
  	"order_reference" varchar NOT NULL,
  	"specimen" boolean DEFAULT false NOT NULL,
  	"account_id" integer,
  	"sequence" numeric,
  	"content" jsonb NOT NULL,
  	"pdf" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "invoices_id" integer;
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_corrects_id_invoices_id_fk" FOREIGN KEY ("corrects_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "invoices_tenant_idx" ON "invoices" USING btree ("tenant_id");
  CREATE INDEX "invoices_corrects_idx" ON "invoices" USING btree ("corrects_id");
  CREATE INDEX "invoices_order_idx" ON "invoices" USING btree ("order_id");
  CREATE INDEX "invoices_order_reference_idx" ON "invoices" USING btree ("order_reference");
  CREATE INDEX "invoices_account_idx" ON "invoices" USING btree ("account_id");
  CREATE INDEX "invoices_sequence_idx" ON "invoices" USING btree ("sequence");
  CREATE INDEX "invoices_updated_at_idx" ON "invoices" USING btree ("updated_at");
  CREATE INDEX "invoices_created_at_idx" ON "invoices" USING btree ("created_at");
  CREATE UNIQUE INDEX "tenant_number_idx" ON "invoices" USING btree ("tenant_id","number");
  CREATE UNIQUE INDEX "order_kind_idx" ON "invoices" USING btree ("order_id","kind");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_invoices_fk" FOREIGN KEY ("invoices_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_invoices_id_idx" ON "payload_locked_documents_rels" USING btree ("invoices_id");

  -- Written by hand.
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_required" CHECK ("tenant_id" IS NOT NULL);
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_amount" CHECK ("total_cents" > 0);
  -- An invoice is paid or has a due date. A credit note has neither, and names its invoice.
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_kind_fields" CHECK (CASE "kind"::text
    WHEN 'invoice' THEN "corrects_id" IS NULL AND ("paid_on" IS NOT NULL OR "due_on" IS NOT NULL)
    ELSE "corrects_id" IS NOT NULL AND "paid_on" IS NULL AND "due_on" IS NULL END);
  CREATE UNIQUE INDEX "invoices_series_idx" ON "invoices" USING btree ("tenant_id", "specimen", "sequence");
  -- A credit note cancels the whole invoice of the same order.
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_whole"
    UNIQUE ("id", "tenant_id", "order_id", "total_cents", "specimen");
  ALTER TABLE "invoices" ADD CONSTRAINT "invoices_corrects_whole_fk"
    FOREIGN KEY ("corrects_id", "tenant_id", "order_id", "total_cents", "specimen")
    REFERENCES "invoices" ("id", "tenant_id", "order_id", "total_cents", "specimen");
  -- An issued document is final. Only its email and its payment are noted, once, and its account forgotten.
  CREATE FUNCTION "invoices_are_final"() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE
    free text[] := ARRAY['emailed_at', 'paid_on', 'account_id', 'updated_at'];
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF to_jsonb(NEW) - free = to_jsonb(OLD) - free
        AND (OLD."emailed_at" IS NULL OR NEW."emailed_at" IS NOT DISTINCT FROM OLD."emailed_at")
        AND (OLD."paid_on" IS NULL OR NEW."paid_on" IS NOT DISTINCT FROM OLD."paid_on")
        AND (NEW."account_id" IS NULL OR NEW."account_id" IS NOT DISTINCT FROM OLD."account_id")
      THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'an issued invoice or credit note can be neither changed nor deleted';
  END $$;
  CREATE TRIGGER "invoices_are_final" BEFORE UPDATE OR DELETE ON "invoices"
    FOR EACH ROW EXECUTE FUNCTION "invoices_are_final"();
  CREATE TRIGGER "invoices_are_never_emptied" BEFORE TRUNCATE ON "invoices"
    FOR EACH STATEMENT EXECUTE FUNCTION "invoices_are_final"();`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`

  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "invoices" WHERE NOT "specimen") THEN
      RAISE EXCEPTION 'real invoices exist: they cannot be deleted';
    END IF;
  END $$;
  DELETE FROM "payload_jobs" WHERE "task_slug"::text IN ('companyInvoice', 'companyInvoiceEmail');
  DELETE FROM "payload_jobs_log" WHERE "task_slug"::text IN ('companyInvoice', 'companyInvoiceEmail');
  -- Before the table: dropping it with CASCADE removes this too, and a second time fails.
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_invoices_fk";
  DROP TABLE "invoices";
  DROP FUNCTION "invoices_are_final"();
  
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'companyOrderNotice', 'courseInvitation', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'companyOrderNotice', 'courseInvitation', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "payload_locked_documents_rels_invoices_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "invoices_id";
  DROP TYPE "public"."enum_invoices_kind";`);
}

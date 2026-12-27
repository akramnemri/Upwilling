/**
 * Public forms (Task 5.4): the messages received (`form_submissions`, one row per message, tenant-scoped) and the
 * « Formulaires » kill switch of each site. Only adds: `DEFAULT true` also fills the settings rows that already exist,
 * so the forms are open after the deploy. The unique index on `dedupe_key` refuses the same message twice.
 * `down` deletes every message received: export them first.
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_form_submissions_interests" AS ENUM('mentoring', 'events', 'communication', 'admin', 'other');
  CREATE TYPE "public"."enum_form_submissions_status" AS ENUM('new', 'inProgress', 'done');
  CREATE TYPE "public"."enum_form_submissions_kind" AS ENUM('contact', 'volunteer');
  CREATE TYPE "public"."enum_form_submissions_availability" AS ENUM('occasional', 'monthly', 'weekly');
  CREATE TABLE "form_submissions_interests" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_form_submissions_interests",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "form_submissions" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"status" "enum_form_submissions_status" DEFAULT 'new' NOT NULL,
  	"kind" "enum_form_submissions_kind" NOT NULL,
  	"name" varchar,
  	"email" varchar,
  	"phone" varchar,
  	"subject" varchar,
  	"availability" "enum_form_submissions_availability",
  	"message" varchar,
  	"anonymized_at" timestamp(3) with time zone,
  	"dedupe_key" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "site_settings" ADD COLUMN "features_forms" boolean DEFAULT true;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "form_submissions_id" integer;
  ALTER TABLE "form_submissions_interests" ADD CONSTRAINT "form_submissions_interests_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."form_submissions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "form_submissions" ADD CONSTRAINT "form_submissions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "form_submissions_interests_order_idx" ON "form_submissions_interests" USING btree ("order");
  CREATE INDEX "form_submissions_interests_parent_idx" ON "form_submissions_interests" USING btree ("parent_id");
  CREATE INDEX "form_submissions_tenant_idx" ON "form_submissions" USING btree ("tenant_id");
  CREATE INDEX "form_submissions_status_idx" ON "form_submissions" USING btree ("status");
  CREATE INDEX "form_submissions_email_idx" ON "form_submissions" USING btree ("email");
  CREATE UNIQUE INDEX "form_submissions_dedupe_key_idx" ON "form_submissions" USING btree ("dedupe_key");
  CREATE INDEX "form_submissions_updated_at_idx" ON "form_submissions" USING btree ("updated_at");
  CREATE INDEX "form_submissions_created_at_idx" ON "form_submissions" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_form_submissions_fk" FOREIGN KEY ("form_submissions_id") REFERENCES "public"."form_submissions"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_form_submissions_id_idx" ON "payload_locked_documents_rels" USING btree ("form_submissions_id");`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "form_submissions_interests" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "form_submissions" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "form_submissions_interests" CASCADE;
  DROP TABLE "form_submissions" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_form_submissions_fk";
  
  DROP INDEX "payload_locked_documents_rels_form_submissions_id_idx";
  ALTER TABLE "site_settings" DROP COLUMN "features_forms";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "form_submissions_id";
  DROP TYPE "public"."enum_form_submissions_interests";
  DROP TYPE "public"."enum_form_submissions_status";
  DROP TYPE "public"."enum_form_submissions_kind";
  DROP TYPE "public"."enum_form_submissions_availability";`);
}

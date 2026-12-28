import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

/**
 * In-company training requests and the academy's appointment link (Task 6.3; AC-07, AC-17). Only adds: existing messages
 * keep empty new columns. Going down refuses while company requests exist (their kind would be unknown): delete them first.
 */
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_form_submissions_request_status" AS ENUM('new', 'quoteSent', 'accepted', 'refused');
  ALTER TYPE "public"."enum_form_submissions_kind" ADD VALUE 'inCompanyRequest';
  ALTER TABLE "site_settings" ADD COLUMN "appointment_url" varchar;
  ALTER TABLE "form_submissions" ADD COLUMN "request_status" "enum_form_submissions_request_status";
  ALTER TABLE "form_submissions" ADD COLUMN "company" varchar;
  ALTER TABLE "form_submissions" ADD COLUMN "participants" numeric;
  ALTER TABLE "form_submissions" ADD COLUMN "training_id" integer;
  ALTER TABLE "form_submissions" ADD CONSTRAINT "form_submissions_training_id_trainings_id_fk" FOREIGN KEY ("training_id") REFERENCES "public"."trainings"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "form_submissions_request_status_idx" ON "form_submissions" USING btree ("request_status");
  CREATE INDEX "form_submissions_training_idx" ON "form_submissions" USING btree ("training_id");`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "form_submissions" DROP CONSTRAINT "form_submissions_training_id_trainings_id_fk";
  
  ALTER TABLE "form_submissions" ALTER COLUMN "kind" SET DATA TYPE text;
  DROP TYPE "public"."enum_form_submissions_kind";
  CREATE TYPE "public"."enum_form_submissions_kind" AS ENUM('contact', 'volunteer');
  ALTER TABLE "form_submissions" ALTER COLUMN "kind" SET DATA TYPE "public"."enum_form_submissions_kind" USING "kind"::"public"."enum_form_submissions_kind";
  DROP INDEX "form_submissions_request_status_idx";
  DROP INDEX "form_submissions_training_idx";
  ALTER TABLE "site_settings" DROP COLUMN "appointment_url";
  ALTER TABLE "form_submissions" DROP COLUMN "request_status";
  ALTER TABLE "form_submissions" DROP COLUMN "company";
  ALTER TABLE "form_submissions" DROP COLUMN "participants";
  ALTER TABLE "form_submissions" DROP COLUMN "training_id";
  DROP TYPE "public"."enum_form_submissions_request_status";`);
}

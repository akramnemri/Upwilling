/**
 * Access to the online courses (Task 8.2, AC-13). The unique indexes and the check at the end of `up` are written by hand. Going
 * back refuses once somebody opened an access, and forgets the invitations.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_enrollments_startsat_tz" AS ENUM('Europe/Paris');
  CREATE TYPE "public"."enum_enrollments_endsat_tz" AS ENUM('Europe/Paris');
  CREATE TYPE "public"."enum_enrollments_status" AS ENUM('invited', 'active', 'ended', 'withdrawn');
  CREATE TYPE "public"."enum_enrollments_origin" AS ENUM('manager', 'order');
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'courseInvitation' BEFORE 'issueReceipt';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'courseInvitation' BEFORE 'issueReceipt';
  CREATE TABLE "enrollments" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"email" varchar NOT NULL,
  	"course_id" integer NOT NULL,
  	"starts_at" timestamp(3) with time zone,
  	"startsat_tz" "enum_enrollments_startsat_tz" DEFAULT 'Europe/Paris',
  	"ends_at" timestamp(3) with time zone,
  	"endsat_tz" "enum_enrollments_endsat_tz" DEFAULT 'Europe/Paris',
  	"status" "enum_enrollments_status" DEFAULT 'invited' NOT NULL,
  	"origin" "enum_enrollments_origin" DEFAULT 'manager' NOT NULL,
  	"company_order_id" integer,
  	"claimed_at" timestamp(3) with time zone,
  	"learner_id" integer,
  	"link_expires_at" timestamp(3) with time zone,
  	"token_hash" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "site_settings" ADD COLUMN "features_online_courses" boolean DEFAULT false;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "enrollments_id" integer;
  ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_company_order_id_company_orders_id_fk" FOREIGN KEY ("company_order_id") REFERENCES "public"."company_orders"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_learner_id_users_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "enrollments_tenant_idx" ON "enrollments" USING btree ("tenant_id");
  CREATE INDEX "enrollments_email_idx" ON "enrollments" USING btree ("email");
  CREATE INDEX "enrollments_course_idx" ON "enrollments" USING btree ("course_id");
  CREATE INDEX "enrollments_status_idx" ON "enrollments" USING btree ("status");
  CREATE INDEX "enrollments_company_order_idx" ON "enrollments" USING btree ("company_order_id");
  CREATE INDEX "enrollments_learner_idx" ON "enrollments" USING btree ("learner_id");
  CREATE UNIQUE INDEX "enrollments_token_hash_idx" ON "enrollments" USING btree ("token_hash");
  CREATE INDEX "enrollments_updated_at_idx" ON "enrollments" USING btree ("updated_at");
  CREATE INDEX "enrollments_created_at_idx" ON "enrollments" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_enrollments_fk" FOREIGN KEY ("enrollments_id") REFERENCES "public"."enrollments"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_enrollments_id_idx" ON "payload_locked_documents_rels" USING btree ("enrollments_id");

  -- One open access per account and course, whatever happens at the same moment.
  CREATE UNIQUE INDEX "enrollments_one_active_idx" ON "enrollments" USING btree ("learner_id", "course_id")
    WHERE "status" = 'active';
  -- A manager's double click invites once. Two orders may invite the same person: undoing one must leave the other.
  CREATE UNIQUE INDEX "enrollments_one_invitation_idx" ON "enrollments" USING btree ("email", "course_id")
    WHERE "status" = 'invited' AND "origin" = 'manager';
  CREATE UNIQUE INDEX "enrollments_order_idx" ON "enrollments" USING btree ("company_order_id", "course_id", "email")
    WHERE "company_order_id" IS NOT NULL;
  ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_dates_check"
    CHECK ("starts_at" IS NOT NULL AND ("ends_at" IS NULL OR "ends_at" > "starts_at"));`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "enrollments" WHERE "claimed_at" IS NOT NULL) THEN
      RAISE EXCEPTION 'people opened their access to courses: restore a backup instead of going down';
    END IF;
  END $$;
  DELETE FROM "payload_jobs" WHERE "task_slug"::text = 'courseInvitation';
  DELETE FROM "payload_jobs_log" WHERE "task_slug"::text = 'courseInvitation';
  ALTER TABLE "enrollments" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "enrollments" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_enrollments_fk";
  
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'companyOrderNotice', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'companyOrderNotice', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "payload_locked_documents_rels_enrollments_id_idx";
  ALTER TABLE "site_settings" DROP COLUMN "features_online_courses";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "enrollments_id";
  DROP TYPE "public"."enum_enrollments_startsat_tz";
  DROP TYPE "public"."enum_enrollments_endsat_tz";
  DROP TYPE "public"."enum_enrollments_status";
  DROP TYPE "public"."enum_enrollments_origin";`);
}

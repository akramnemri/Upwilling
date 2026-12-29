/**
 * Review of the online courses (Task 8.4, AC-18 to AC-21). Written by hand: the steps of the courses already online, at the end of
 * `up`, and the start of `down`, which refuses once somebody wrote in a review and forgets the waiting emails.
 */
import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_course_reviews_kind" AS ENUM('comment', 'submitted', 'resumed', 'changesRequested', 'published');
  CREATE TYPE "public"."enum_course_reviews_side" AS ENUM('academy', 'trainer');
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'courseReviewEmail' BEFORE 'issueReceipt';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'courseReviewEmail' BEFORE 'issueReceipt';
  CREATE TABLE "course_reviews" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"course_id" integer NOT NULL,
  	"lesson_id" integer,
  	"kind" "enum_course_reviews_kind" NOT NULL,
  	"message" varchar,
  	"side" "enum_course_reviews_side" NOT NULL,
  	"author_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "course_reviews_id" integer;
  ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "course_reviews_tenant_idx" ON "course_reviews" USING btree ("tenant_id");
  CREATE INDEX "course_reviews_course_idx" ON "course_reviews" USING btree ("course_id");
  CREATE INDEX "course_reviews_lesson_idx" ON "course_reviews" USING btree ("lesson_id");
  CREATE INDEX "course_reviews_author_idx" ON "course_reviews" USING btree ("author_id");
  CREATE INDEX "course_reviews_updated_at_idx" ON "course_reviews" USING btree ("updated_at");
  CREATE INDEX "course_reviews_created_at_idx" ON "course_reviews" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_course_reviews_fk" FOREIGN KEY ("course_reviews_id") REFERENCES "public"."course_reviews"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_course_reviews_id_idx" ON "payload_locked_documents_rels" USING btree ("course_reviews_id");

  -- Courses already online count as reviewed: their trainer's next change makes them a draft again.
  INSERT INTO "course_reviews" ("tenant_id", "course_id", "kind", "side")
    SELECT "tenant_id", "id", 'published', 'academy' FROM "courses" WHERE "_status" = 'published';`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "course_reviews" WHERE "author_id" IS NOT NULL) THEN
      RAISE EXCEPTION 'courses were reviewed: restore a backup instead of going down';
    END IF;
  END $$;
  DELETE FROM "payload_jobs" WHERE "task_slug"::text = 'courseReviewEmail';
  DELETE FROM "payload_jobs_log" WHERE "task_slug"::text = 'courseReviewEmail';
  ALTER TABLE "course_reviews" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "course_reviews" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_course_reviews_fk";
  
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'companyOrderNotice', 'companyInvoice', 'companyInvoiceEmail', 'courseInvitation', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate', 'seatNotification', 'processStripeEvent', 'companyOrderNotice', 'companyInvoice', 'companyInvoiceEmail', 'courseInvitation', 'issueReceipt', 'receiptEmail', 'refundNotice');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "payload_locked_documents_rels_course_reviews_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "course_reviews_id";
  DROP TYPE "public"."enum_course_reviews_kind";
  DROP TYPE "public"."enum_course_reviews_side";`);
}

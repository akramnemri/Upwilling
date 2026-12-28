import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

// Public sessions, seats and waitlist (Task 6.2): two new tables, one kill switch (on for existing sites) and one job
// task. The last statement of `up` is written by hand, because Payload cannot declare it: one active reservation per
// person and session, and the rules the seat service relies on, held by the database itself (01_ARCHITECTURE.md §9).
// `migrate:create` does not know these constraints; keep them if this migration is generated again.

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_public_sessions_status" AS ENUM('draft', 'open', 'cancelled');
  CREATE TYPE "public"."enum_public_sessions_startsat_tz" AS ENUM('Europe/Paris');
  CREATE TYPE "public"."enum_public_sessions_endsat_tz" AS ENUM('Europe/Paris');
  CREATE TYPE "public"."enum_seat_reservations_status" AS ENUM('held', 'waitlisted', 'offered', 'confirmed', 'released', 'expired');
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'seatNotification';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'seatNotification';
  CREATE TABLE "public_sessions" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"status" "enum_public_sessions_status" DEFAULT 'draft' NOT NULL,
  	"training_id" integer NOT NULL,
  	"starts_at" timestamp(3) with time zone NOT NULL,
  	"startsat_tz" "enum_public_sessions_startsat_tz" DEFAULT 'Europe/Paris' NOT NULL,
  	"ends_at" timestamp(3) with time zone NOT NULL,
  	"endsat_tz" "enum_public_sessions_endsat_tz" DEFAULT 'Europe/Paris' NOT NULL,
  	"location" varchar NOT NULL,
  	"capacity" numeric NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "seat_reservations" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"status" "enum_seat_reservations_status" NOT NULL,
  	"session_id" integer NOT NULL,
  	"participant_id" integer,
  	"expires_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "site_settings" ADD COLUMN "features_seat_booking" boolean DEFAULT true;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "public_sessions_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "seat_reservations_id" integer;
  ALTER TABLE "public_sessions" ADD CONSTRAINT "public_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "public_sessions" ADD CONSTRAINT "public_sessions_training_id_trainings_id_fk" FOREIGN KEY ("training_id") REFERENCES "public"."trainings"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "seat_reservations" ADD CONSTRAINT "seat_reservations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "seat_reservations" ADD CONSTRAINT "seat_reservations_session_id_public_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."public_sessions"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "seat_reservations" ADD CONSTRAINT "seat_reservations_participant_id_users_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "public_sessions_tenant_idx" ON "public_sessions" USING btree ("tenant_id");
  CREATE INDEX "public_sessions_status_idx" ON "public_sessions" USING btree ("status");
  CREATE INDEX "public_sessions_training_idx" ON "public_sessions" USING btree ("training_id");
  CREATE INDEX "public_sessions_updated_at_idx" ON "public_sessions" USING btree ("updated_at");
  CREATE INDEX "public_sessions_created_at_idx" ON "public_sessions" USING btree ("created_at");
  CREATE INDEX "seat_reservations_tenant_idx" ON "seat_reservations" USING btree ("tenant_id");
  CREATE INDEX "seat_reservations_status_idx" ON "seat_reservations" USING btree ("status");
  CREATE INDEX "seat_reservations_session_idx" ON "seat_reservations" USING btree ("session_id");
  CREATE INDEX "seat_reservations_participant_idx" ON "seat_reservations" USING btree ("participant_id");
  CREATE INDEX "seat_reservations_expires_at_idx" ON "seat_reservations" USING btree ("expires_at");
  CREATE INDEX "seat_reservations_updated_at_idx" ON "seat_reservations" USING btree ("updated_at");
  CREATE INDEX "seat_reservations_created_at_idx" ON "seat_reservations" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_public_sessions_fk" FOREIGN KEY ("public_sessions_id") REFERENCES "public"."public_sessions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_seat_reservations_fk" FOREIGN KEY ("seat_reservations_id") REFERENCES "public"."seat_reservations"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_public_sessions_id_idx" ON "payload_locked_documents_rels" USING btree ("public_sessions_id");
  CREATE INDEX "payload_locked_documents_rels_seat_reservations_id_idx" ON "payload_locked_documents_rels" USING btree ("seat_reservations_id");`);

  await db.execute(sql`
  CREATE UNIQUE INDEX "seat_reservations_one_active_idx" ON "seat_reservations" ("session_id", "participant_id")
    WHERE "status" IN ('held', 'offered', 'confirmed', 'waitlisted');
  ALTER TABLE "seat_reservations" ADD CONSTRAINT "seat_reservations_deadline_check"
    CHECK (("status" IN ('held', 'offered')) = ("expires_at" IS NOT NULL));
  ALTER TABLE "public_sessions" ADD CONSTRAINT "public_sessions_capacity_check" CHECK ("capacity" >= 1);
  ALTER TABLE "public_sessions" ADD CONSTRAINT "public_sessions_dates_check" CHECK ("ends_at" > "starts_at");`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "public_sessions" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "seat_reservations" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "public_sessions" CASCADE;
  DROP TABLE "seat_reservations" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_public_sessions_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_seat_reservations_fk";
  
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'sendEmail', 'revalidate');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "payload_locked_documents_rels_public_sessions_id_idx";
  DROP INDEX "payload_locked_documents_rels_seat_reservations_id_idx";
  ALTER TABLE "site_settings" DROP COLUMN "features_seat_booking";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "public_sessions_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "seat_reservations_id";
  DROP TYPE "public"."enum_public_sessions_status";
  DROP TYPE "public"."enum_public_sessions_startsat_tz";
  DROP TYPE "public"."enum_public_sessions_endsat_tz";
  DROP TYPE "public"."enum_seat_reservations_status";`);
}

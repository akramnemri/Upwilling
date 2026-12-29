/**
 * Progress of the learners (Task 8.3, ADR-038): one row per account and lesson. Written by hand, without a schema snapshot: not a
 * Payload collection (lms `lesson-progress` reads and writes it with SQL), so `migrate:create` cannot see it. Deleting an account
 * or a lesson takes its rows away. Going back refuses once somebody finished a lesson.
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TABLE "lesson_progress" (
  	"learner_id" integer NOT NULL,
  	"lesson_id" integer NOT NULL,
  	"opened_at" timestamp(3) with time zone NOT NULL,
  	"done_at" timestamp(3) with time zone,
  	CONSTRAINT "lesson_progress_pk" PRIMARY KEY ("learner_id", "lesson_id"),
  	CONSTRAINT "lesson_progress_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "users"("id") ON DELETE CASCADE,
  	CONSTRAINT "lesson_progress_lesson_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE
  );
  CREATE INDEX "lesson_progress_lesson_idx" ON "lesson_progress" ("lesson_id");`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "lesson_progress" WHERE "done_at" IS NOT NULL) THEN
      RAISE EXCEPTION 'people finished lessons: restore a backup instead of going down';
    END IF;
  END $$;
  DROP TABLE "lesson_progress";`);
}

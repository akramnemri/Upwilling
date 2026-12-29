/**
 * How the online courses are followed (Task 9.1, ADR-043): five more names of counted events, and the steps already counted for each
 * access. That table is written by hand: not a Payload collection (lms `learning-events` reads and writes it with SQL), so
 * `migrate:create` cannot see it. Deleting an access takes its rows away. `down` deletes the events with these names, which the
 * older list cannot hold, and the steps.
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'course_access_opened';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'course_started';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'course_progressed';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'course_completed';
  ALTER TYPE "public"."enum_analytics_events_event_name" ADD VALUE 'course_access_ended';
  CREATE TABLE "course_access_steps" (
  	"enrollment_id" integer NOT NULL,
  	"step" varchar(20) NOT NULL,
  	CONSTRAINT "course_access_steps_pk" PRIMARY KEY ("enrollment_id", "step"),
  	CONSTRAINT "course_access_steps_enrollment_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE CASCADE
  );`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE "course_access_steps";
  DELETE FROM "analytics_events" WHERE "event_name"::text LIKE 'course%';
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE text;
  DROP TYPE "public"."enum_analytics_events_event_name";
  CREATE TYPE "public"."enum_analytics_events_event_name" AS ENUM('volunteer_application_received', 'contact_message_received', 'membership_checkout_started', 'membership_activated', 'donation_checkout_started', 'donation_received', 'order_form_opened', 'order_placed', 'order_payment_opened', 'order_paid', 'order_cancelled', 'order_to_refund');
  ALTER TABLE "analytics_events" ALTER COLUMN "event_name" SET DATA TYPE "public"."enum_analytics_events_event_name" USING "event_name"::"public"."enum_analytics_events_event_name";`);
}
